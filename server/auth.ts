/**
 * First-party account + session authentication for THREADGLASS.
 *
 * Email/password accounts backed by the server-owned document store
 * (PostgreSQL in production, SQLite locally) with opaque HttpOnly session
 * cookies (also accepted as Bearer tokens for CLI/API clients).
 */
import { createHash, randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import type { Request, Response } from 'express';
import { getDb } from './store.ts';
import { canDeliverToUsers } from './emailDelivery.ts';

export const SESSION_COOKIE = 'tg_session';
/** __Host- variant used whenever the cookie is Secure (production, req.secure
 * or forwarded HTTPS): host-only, Secure, Path=/ so it cannot be shadowed by
 * subdomain cookie injection. */
export const SECURE_SESSION_COOKIE = '__Host-tg_session';
export const CSRF_COOKIE = 'csrf_token';
export const CSRF_HEADER = 'x-csrf-token';
export const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
/** Sessions are rotated (sliding renewal) when they have this much time left. */
const SESSION_RENEW_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const SCRYPT_KEYLEN = 64;

export interface AuthUser {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  privilege: 'admin' | 'elevated' | 'standard' | 'read_only';
  platformAdmin: boolean;
  createdAt: string;
}

interface UserRow {
  uid: string;
  email: string;
  display_name: string;
  password_hash: string;
  email_verified: number;
  privilege: string;
  platform_admin: number;
  created_at: string;
}

const schemaReady = new WeakSet<object>();

async function ensureSchema(): Promise<void> {
  const store = getDb();
  if (schemaReady.has(store)) return;
  await store.sql.exec(`
    CREATE TABLE IF NOT EXISTS auth_users (
      uid TEXT PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      display_name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      email_verified INTEGER NOT NULL DEFAULT 0,
      privilege TEXT NOT NULL DEFAULT 'standard',
      platform_admin INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS auth_sessions (
      token_hash TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_auth_sessions_uid ON auth_sessions(uid);
    CREATE TABLE IF NOT EXISTS auth_tokens (
      token_hash TEXT PRIMARY KEY,
      uid TEXT NOT NULL,
      email TEXT NOT NULL,
      purpose TEXT NOT NULL,
      created_at TEXT NOT NULL,
      expires_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_auth_tokens_uid ON auth_tokens(uid);
  `);
  schemaReady.add(store);
}

function platformAdminEmails(): Set<string> {
  const raw = process.env.THREADGLASS_PLATFORM_ADMINS?.trim();
  if (!raw) return new Set();
  return new Set(
    raw
      .split(',')
      .map((item) => item.trim().toLowerCase())
      .filter(Boolean),
  );
}

export function hashPassword(password: string): string {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(password, salt, SCRYPT_KEYLEN).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

export function verifyPassword(password: string, stored: string): boolean {
  const parts = stored.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  try {
    const expected = Buffer.from(expectedHex, 'hex');
    const actual = scryptSync(password, salt, expected.length);
    return expected.length === actual.length && timingSafeEqual(expected, actual);
  } catch {
    return false;
  }
}

function rowToUser(row: UserRow): AuthUser {
  const privilege =
    row.privilege === 'admin' || row.privilege === 'elevated' || row.privilege === 'read_only'
      ? row.privilege
      : 'standard';
  return {
    uid: row.uid,
    email: row.email,
    displayName: row.display_name,
    emailVerified: Number(row.email_verified) === 1,
    privilege,
    platformAdmin: Number(row.platform_admin) === 1,
    createdAt: row.created_at,
  };
}

/**
 * Keeps account flags aligned with THREADGLASS_PLATFORM_ADMINS: an existing
 * account whose email is added to the admin list is promoted on its next
 * session check or sign-in (no manual database edit needed).
 */
async function syncEnvPlatformAdmin(user: AuthUser): Promise<AuthUser> {
  if (user.platformAdmin && user.privilege === 'admin') return user;
  // Admin promotion requires a verified email address: otherwise an attacker
  // could pre-register an allow-listed address before its owner signs up.
  if (!user.emailVerified) return user;
  if (!platformAdminEmails().has(user.email)) return user;
  await ensureSchema();
  await getDb().sql.run(
    "UPDATE auth_users SET privilege = 'admin', platform_admin = 1 WHERE uid = ?",
    [user.uid],
  );
  return { ...user, privilege: 'admin', platformAdmin: true };
}

/** Promotes an existing account to platform admin (used by the admin:grant CLI). */
export async function grantPlatformAdmin(
  email: string,
): Promise<{ ok: true; user: AuthUser } | { ok: false; error: string }> {
  await ensureSchema();
  const normalized = normalizeEmail(email);
  const row = await getDb().sql.get<UserRow>('SELECT * FROM auth_users WHERE email = ?', [normalized]);
  if (!row) {
    return {
      ok: false,
      error: `No account exists for ${normalized}. Register it first, then run this command again.`,
    };
  }
  await getDb().sql.run(
    "UPDATE auth_users SET privilege = 'admin', platform_admin = 1 WHERE uid = ?",
    [row.uid],
  );
  return { ok: true, user: { ...rowToUser(row), privilege: 'admin', platformAdmin: true } };
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) && email.length <= 254;
}

export async function userCount(): Promise<number> {
  await ensureSchema();
  const row = await getDb().sql.get<{ count: number | string }>(
    'SELECT COUNT(*) AS count FROM auth_users',
  );
  return Number(row?.count ?? 0);
}

export async function getUserByUid(uid: string): Promise<AuthUser | null> {
  await ensureSchema();
  const row = await getDb().sql.get<UserRow>('SELECT * FROM auth_users WHERE uid = ?', [uid]);
  return row ? syncEnvPlatformAdmin(rowToUser(row)) : null;
}

export async function getUserByEmail(email: string): Promise<AuthUser | null> {
  await ensureSchema();
  const row = await getDb().sql.get<UserRow>('SELECT * FROM auth_users WHERE email = ?', [
    normalizeEmail(email),
  ]);
  return row ? rowToUser(row) : null;
}

export interface RegisterInput {
  email: string;
  password: string;
  displayName?: string;
}

export type RegisterResult =
  | { ok: true; user: AuthUser; verificationRequired: boolean }
  | { ok: false; code: string; error: string };

export async function registerUser(input: RegisterInput): Promise<RegisterResult> {
  await ensureSchema();
  const email = normalizeEmail(input.email);
  if (!isValidEmail(email)) {
    return { ok: false, code: 'invalid_email', error: 'Enter a valid email address.' };
  }
  if (typeof input.password !== 'string' || input.password.length < 8 || input.password.length > 200) {
    return {
      ok: false,
      code: 'weak_password',
      error: 'Password must be between 8 and 200 characters.',
    };
  }
  if (await getUserByEmail(email)) {
    return {
      ok: false,
      code: 'email_in_use',
      error: 'An account already exists for this email. Sign in instead.',
    };
  }
  const admins = platformAdminEmails();
  // When transactional email delivery is configured, new accounts must verify
  // their email address before privileged/cloud actions are allowed. Without a
  // deliverable sender (local dev / unconfigured deployments) accounts are
  // auto-verified so the product remains usable.
  const verificationRequired = canDeliverToUsers();
  // Platform admins come from THREADGLASS_PLATFORM_ADMINS. When that list is
  // not configured, the very first registered account bootstraps the install
  // as platform admin so a fresh deployment is immediately manageable.
  const isFirstUser = (await userCount()) === 0;
  const willBeAdmin = admins.has(email) || (admins.size === 0 && isFirstUser);
  const platformAdmin = willBeAdmin && !verificationRequired;
  const emailVerified = verificationRequired ? 0 : 1;
  const uid = `u-${randomBytes(12).toString('hex')}`;
  const displayName =
    (input.displayName ?? '').trim().slice(0, 100) || email.split('@')[0].slice(0, 100) || 'Operator';
  const now = new Date().toISOString();
  try {
    await getDb().sql.run(
      `INSERT INTO auth_users (uid, email, display_name, password_hash, email_verified, privilege, platform_admin, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        uid,
        email,
        displayName,
        hashPassword(input.password),
        emailVerified,
        platformAdmin ? 'admin' : 'standard',
        platformAdmin ? 1 : 0,
        now,
      ],
    );
  } catch (error) {
    // Unique-constraint race on concurrent registrations for the same email.
    const message = error instanceof Error ? error.message : String(error);
    if (/unique|duplicate/i.test(message)) {
      return {
        ok: false,
        code: 'email_in_use',
        error: 'An account already exists for this email. Sign in instead.',
      };
    }
    throw error;
  }
  const user = await getUserByUid(uid);
  if (!user) {
    return { ok: false, code: 'registration_failed', error: 'Could not create the account.' };
  }
  return { ok: true, user, verificationRequired };
}

export type AuthTokenPurpose = 'verify_email' | 'reset_password';

/** Creates a single-use, hashed, time-limited token for email verification or password reset. */
export async function createAuthToken(
  uid: string,
  email: string,
  purpose: AuthTokenPurpose,
  ttlMs: number,
): Promise<{ token: string; expiresAt: string }> {
  await ensureSchema();
  const token = randomBytes(32).toString('hex');
  const now = Date.now();
  const expiresAt = new Date(now + ttlMs).toISOString();
  // Only the most recent token per account+purpose stays valid.
  await getDb().sql.run('DELETE FROM auth_tokens WHERE uid = ? AND purpose = ?', [uid, purpose]);
  await getDb().sql.run(
    'INSERT INTO auth_tokens (token_hash, uid, email, purpose, created_at, expires_at) VALUES (?, ?, ?, ?, ?, ?)',
    [hashToken(token), uid, normalizeEmail(email), purpose, new Date(now).toISOString(), expiresAt],
  );
  return { token, expiresAt };
}

/** Validates and consumes a single-use token. Returns the bound account or null. */
export async function consumeAuthToken(
  token: string,
  purpose: AuthTokenPurpose,
): Promise<{ uid: string; email: string } | null> {
  if (!token || token.length < 32) return null;
  await ensureSchema();
  const tokenHash = hashToken(token);
  const row = await getDb().sql.get<{ uid: string; email: string; purpose: string; expires_at: string }>(
    'SELECT uid, email, purpose, expires_at FROM auth_tokens WHERE token_hash = ?',
    [tokenHash],
  );
  if (!row || row.purpose !== purpose) return null;
  await getDb().sql.run('DELETE FROM auth_tokens WHERE token_hash = ?', [tokenHash]);
  if (Date.parse(row.expires_at) <= Date.now()) return null;
  return { uid: row.uid, email: row.email };
}

/** Marks an account email verified and applies admin bootstrap/promotion rules. */
export async function markEmailVerified(uid: string): Promise<AuthUser | null> {
  await ensureSchema();
  await getDb().sql.run('UPDATE auth_users SET email_verified = 1 WHERE uid = ?', [uid]);
  const user = await getUserByUid(uid);
  if (!user) return null;
  const admins = platformAdminEmails();
  const shouldBootstrap =
    !user.platformAdmin &&
    (admins.has(user.email) || (admins.size === 0 && (await userCount()) === 1));
  if (shouldBootstrap) {
    await getDb().sql.run(
      "UPDATE auth_users SET privilege = 'admin', platform_admin = 1 WHERE uid = ?",
      [uid],
    );
    return getUserByUid(uid);
  }
  return user;
}

/** Housekeeping: removes expired sessions and auth tokens. */
export async function cleanupExpiredAuthRecords(nowMs: number = Date.now()): Promise<{ sessions: number; tokens: number }> {
  await ensureSchema();
  const nowIso = new Date(nowMs).toISOString();
  const sessions = await getDb().sql.run('DELETE FROM auth_sessions WHERE expires_at <= ?', [nowIso]);
  const tokens = await getDb().sql.run('DELETE FROM auth_tokens WHERE expires_at <= ?', [nowIso]);
  return { sessions: sessions.changes, tokens: tokens.changes };
}

export async function authenticateUser(email: string, password: string): Promise<AuthUser | null> {
  await ensureSchema();
  const normalized = normalizeEmail(email);
  const row = await getDb().sql.get<UserRow>('SELECT * FROM auth_users WHERE email = ?', [normalized]);
  if (!row) {
    // Constant-ish work factor to reduce account enumeration timing signal.
    verifyPassword(String(password ?? ''), hashPassword('not-a-real-password'));
    return null;
  }
  if (!verifyPassword(String(password ?? ''), row.password_hash)) return null;
  return syncEnvPlatformAdmin(rowToUser(row));
}

function hashToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}

export async function createSession(uid: string): Promise<{ token: string; expiresAt: string }> {
  await ensureSchema();
  const token = randomBytes(32).toString('hex');
  const now = Date.now();
  const expiresAt = new Date(now + SESSION_TTL_MS).toISOString();
  await getDb().sql.run(
    'INSERT INTO auth_sessions (token_hash, uid, created_at, expires_at) VALUES (?, ?, ?, ?)',
    [hashToken(token), uid, new Date(now).toISOString(), expiresAt],
  );
  return { token, expiresAt };
}

export interface SessionRecord {
  user: AuthUser;
  expiresAt: string;
}

export async function getSession(token: string): Promise<SessionRecord | null> {
  if (!token || token.length < 32) return null;
  await ensureSchema();
  const tokenHash = hashToken(token);
  const session = await getDb().sql.get<{ uid: string; expires_at: string }>(
    'SELECT uid, expires_at FROM auth_sessions WHERE token_hash = ?',
    [tokenHash],
  );
  if (!session) return null;
  if (Date.parse(session.expires_at) <= Date.now()) {
    await revokeSession(token);
    return null;
  }
  const user = await getUserByUid(session.uid);
  if (!user) return null;
  return { user, expiresAt: session.expires_at };
}

export async function getSessionUser(token: string): Promise<AuthUser | null> {
  return (await getSession(token))?.user ?? null;
}

/**
 * Sliding session renewal: when a valid session is within the renewal window,
 * issue a fresh token, revoke the old one and return the new cookie payload.
 * Fresh sessions are left untouched so the token does not churn on every call.
 */
export async function rotateSessionIfNeeded(
  token: string,
  nowMs: number = Date.now(),
): Promise<{ token: string; expiresAt: string; rotated: boolean } | null> {
  const session = await getSession(token);
  if (!session) return null;
  const remainingMs = Date.parse(session.expiresAt) - nowMs;
  if (remainingMs > SESSION_RENEW_WINDOW_MS) {
    return { token, expiresAt: session.expiresAt, rotated: false };
  }
  const next = await createSession(session.user.uid);
  // Do NOT revoke the presented token here: the request that triggered rotation
  // is still authenticating with it, and concurrent/in-flight requests may use
  // it too. The old row keeps its original (near) expiry and disappears on its
  // own; the new cookie carries the fresh 30-day session.
  return { ...next, rotated: true };
}

export async function revokeSession(token: string): Promise<void> {
  await ensureSchema();
  await getDb().sql.run('DELETE FROM auth_sessions WHERE token_hash = ?', [hashToken(token)]);
}

export async function revokeAllSessions(uid: string): Promise<void> {
  await ensureSchema();
  await getDb().sql.run('DELETE FROM auth_sessions WHERE uid = ?', [uid]);
}

export async function updateUserPassword(uid: string, newPassword: string): Promise<boolean> {
  await ensureSchema();
  if (typeof newPassword !== 'string' || newPassword.length < 8 || newPassword.length > 200) return false;
  await getDb().sql.run('UPDATE auth_users SET password_hash = ? WHERE uid = ?', [
    hashPassword(newPassword),
    uid,
  ]);
  return true;
}

export function parseCookies(req: Request): Record<string, string> {
  const header = req.headers.cookie;
  if (!header) return {};
  const out: Record<string, string> = {};
  for (const part of header.split(';')) {
    const index = part.indexOf('=');
    if (index === -1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (!key) continue;
    try {
      out[key] = decodeURIComponent(value);
    } catch {
      out[key] = value;
    }
  }
  return out;
}

/**
 * Cookie name for the session cookie on this request: the __Host- variant
 * whenever the cookie is Secure, the legacy name otherwise (kept so insecure
 * local dev keeps working).
 */
export function sessionCookieName(secure: boolean): string {
  return secure ? SECURE_SESSION_COOKIE : SESSION_COOKIE;
}

/** Both session cookie names, legacy first. */
export function sessionCookieNames(): [string, string] {
  return [SESSION_COOKIE, SECURE_SESSION_COOKIE];
}

/**
 * Session token from the cookie jar, either name. The __Host- cookie wins
 * when both are present so a subdomain-injected legacy cookie cannot shadow
 * the hardened one.
 */
export function extractCookieSessionToken(req: Request): string | null {
  const cookies = parseCookies(req);
  const token = cookies[SECURE_SESSION_COOKIE] ?? cookies[SESSION_COOKIE];
  return typeof token === 'string' && token ? token : null;
}

export function extractSessionToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) {
    const token = authHeader.slice('Bearer '.length).trim();
    if (token) return token;
  }
  return extractCookieSessionToken(req);
}

/**
 * Whether the session cookie should carry the Secure attribute. Production is
 * always secure; a TLS-terminating proxy in front of a dev server also counts
 * when Express sees the forwarded protocol (TRUST_PROXY=1).
 */
export function shouldUseSecureCookie(
  req: Pick<Request, 'secure' | 'headers'>,
  isProduction: boolean,
): boolean {
  if (isProduction) return true;
  if (req.secure) return true;
  const forwarded = req.headers?.['x-forwarded-proto'];
  const proto = Array.isArray(forwarded) ? forwarded[0] : forwarded;
  return typeof proto === 'string' && proto.split(',')[0].trim().toLowerCase() === 'https';
}

function appendSetCookie(res: Response, cookie: string): void {
  const existing = res.getHeader('Set-Cookie');
  if (!existing) {
    res.setHeader('Set-Cookie', cookie);
    return;
  }
  const list = Array.isArray(existing) ? existing.map(String) : [String(existing)];
  res.setHeader('Set-Cookie', [...list, cookie]);
}

/**
 * Max-Age seconds for a cookie lifetime, clamped: non-finite or negative
 * lifetimes clear immediately instead of emitting a bogus attribute.
 */
function cookieMaxAgeSeconds(ttlMs: number): number {
  const seconds = Math.floor(ttlMs / 1000);
  if (!Number.isFinite(seconds) || seconds <= 0) return 0;
  return seconds;
}

/** Expires attribute that is always a valid HTTP date, never "Invalid Date". */
function cookieExpiresAttribute(expiresAt: string | undefined, defaultTtlMs: number): string {
  const expiryMs = expiresAt ? Date.parse(expiresAt) : NaN;
  const ms = Number.isFinite(expiryMs) ? expiryMs : Date.now() + defaultTtlMs;
  const date = new Date(ms);
  return Number.isFinite(date.getTime()) ? date.toUTCString() : new Date(0).toUTCString();
}

export function setSessionCookie(
  res: Response,
  token: string,
  secure: boolean,
  expiresAt?: string,
): void {
  const name = sessionCookieName(secure);
  const maxAgeSeconds = cookieMaxAgeSeconds(SESSION_TTL_MS);
  const expiresDate = cookieExpiresAttribute(expiresAt, SESSION_TTL_MS);
  const parts = [
    `${name}=${encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSeconds}`,
    `Expires=${expiresDate}`,
  ];
  if (secure) parts.push('Secure');
  appendSetCookie(res, parts.join('; '));
}

export function clearSessionCookie(res: Response, secure: boolean): void {
  for (const name of sessionCookieNames()) {
    const parts = [
      `${name}=`,
      'Path=/',
      'HttpOnly',
      'SameSite=Lax',
      'Max-Age=0',
      'Expires=Thu, 01 Jan 1970 00:00:00 GMT',
    ];
    if (secure) parts.push('Secure');
    appendSetCookie(res, parts.join('; '));
  }
}

/**
 * Double-submit CSRF token: a readable csrf_token cookie the browser echoes
 * back in X-CSRF-Token on state-changing session-authenticated requests.
 */
export function generateCsrfToken(): string {
  return randomBytes(32).toString('hex');
}

export function setCsrfCookie(res: Response, token: string, secure: boolean): void {
  const parts = [`${CSRF_COOKIE}=${token}`, 'Path=/', 'SameSite=Lax'];
  if (secure) parts.push('Secure');
  appendSetCookie(res, parts.join('; '));
}

/**
 * Keeps the browser's existing csrf_token when it already sent one (stable
 * across tabs) and issues a fresh server-random token otherwise.
 */
export function ensureCsrfCookie(req: Request, res: Response, secure: boolean): void {
  if (req.headers.authorization) return;
  const cookies = parseCookies(req);
  const existing = cookies[CSRF_COOKIE];
  if (typeof existing === 'string' && existing) return;
  setCsrfCookie(res, generateCsrfToken(), secure);
}

function constantTimeEqualStrings(a: string, b: string): boolean {
  const left = Buffer.from(String(a ?? ''), 'utf8');
  const right = Buffer.from(String(b ?? ''), 'utf8');
  if (left.length === 0 || left.length !== right.length) return false;
  try {
    return timingSafeEqual(left, right);
  } catch {
    return false;
  }
}

function firstHeaderValue(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0];
  return '';
}

/** Constant-time double-submit check: X-CSRF-Token must equal csrf_token cookie. */
export function csrfTokenMatches(cookieValue: unknown, headerValue: unknown): boolean {
  return constantTimeEqualStrings(
    typeof cookieValue === 'string' ? cookieValue : firstHeaderValue(cookieValue),
    firstHeaderValue(headerValue),
  );
}

export function verifyCsrfRequest(req: Request): boolean {
  const cookies = parseCookies(req);
  return csrfTokenMatches(cookies[CSRF_COOKIE], req.headers[CSRF_HEADER]);
}

/**
 * Express middleware helper: transparently renews an expiring cookie session
 * so active users are not signed out mid-work, and never interferes with
 * Bearer-token API clients or unauthenticated requests.
 */
export async function refreshSessionCookieIfNeeded(
  req: Request,
  res: Response,
  isProduction: boolean,
): Promise<void> {
  if (res.headersSent) return;
  const authHeader = req.headers.authorization;
  if (authHeader?.startsWith('Bearer ')) return;
  const token = extractCookieSessionToken(req);
  if (!token) return;
  try {
    const result = await rotateSessionIfNeeded(token);
    if (result?.rotated) {
      setSessionCookie(res, result.token, shouldUseSecureCookie(req, isProduction), result.expiresAt);
    }
  } catch {
    // Session refresh is best-effort and must never fail a request.
  }
}
