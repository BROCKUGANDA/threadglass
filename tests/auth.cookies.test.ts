import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  SESSION_COOKIE,
  SESSION_TTL_MS,
  clearSessionCookie,
  createSession,
  extractCookieSessionToken,
  extractSessionToken,
  getSession,
  parseCookies,
  refreshSessionCookieIfNeeded,
  registerUser,
  revokeSession,
  rotateSessionIfNeeded,
  setSessionCookie,
  shouldUseSecureCookie,
} from '../server/auth';
import { getDb, resetDbForTests } from '../server/store';

process.env.THREADGLASS_DB_PATH = path.join(
  os.tmpdir(),
  `threadglass-cookie-test-${process.pid}-${Date.now()}.sqlite`,
);
delete process.env.THREADGLASS_PLATFORM_ADMINS;
delete process.env.THREADGLASS_DATABASE_URL;
delete process.env.DATABASE_URL;
try {
  fs.rmSync(process.env.THREADGLASS_DB_PATH, { force: true });
} catch {
  // ignore
}
resetDbForTests();

function fakeRes() {
  const headers = new Map<string, string | string[]>();
  return {
    headers,
    getHeader(name: string) {
      return headers.get(name.toLowerCase());
    },
    setHeader(name: string, value: string | string[]) {
      headers.set(name.toLowerCase(), value);
      return this;
    },
    get setCookie(): string[] {
      const value = headers.get('set-cookie');
      if (!value) return [];
      return Array.isArray(value) ? value : [value];
    },
  };
}

test('session cookie carries HttpOnly, SameSite, Path, Max-Age and Expires attributes', () => {
  const res = fakeRes();
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS).toISOString();
  setSessionCookie(res as never, 'a'.repeat(64), false, expiresAt);
  const cookies = res.setCookie;
  assert.equal(cookies.length, 1);
  const cookie = cookies[0];
  assert.match(cookie, new RegExp(`^${SESSION_COOKIE}=${'a'.repeat(64)}`));
  assert.match(cookie, /Path=\//);
  assert.match(cookie, /HttpOnly/);
  assert.match(cookie, /SameSite=Lax/);
  assert.match(cookie, /Max-Age=2592000/);
  assert.match(cookie, /Expires=/);
  assert.equal(/;\s*Secure/i.test(cookie), false);

  const prodRes = fakeRes();
  setSessionCookie(prodRes as never, 'b'.repeat(64), true);
  assert.match(prodRes.setCookie[0], /;\s*Secure/);
});

test('clearing the session cookie expires it immediately and keeps Secure in production', () => {
  const devRes = fakeRes();
  clearSessionCookie(devRes as never, false);
  const devCookie = devRes.setCookie[0];
  assert.match(devCookie, new RegExp(`^${SESSION_COOKIE}=;`));
  assert.match(devCookie, /Max-Age=0/);
  assert.match(devCookie, /Expires=Thu, 01 Jan 1970 00:00:00 GMT/);
  assert.equal(/Secure/.test(devCookie), false);

  const prodRes = fakeRes();
  clearSessionCookie(prodRes as never, true);
  assert.match(prodRes.setCookie[0], /;\s*Secure/);
});

test('cookie parsing and token extraction prefer Bearer tokens over cookies', () => {
  const parsed = parseCookies({
    headers: { cookie: `theme=dark; ${SESSION_COOKIE}=abc%2F123; other=value` },
  } as never);
  assert.equal(parsed[SESSION_COOKIE], 'abc/123');
  assert.equal(parsed.theme, 'dark');

  const req = {
    headers: {
      cookie: `${SESSION_COOKIE}=${'c'.repeat(64)}`,
      authorization: `Bearer ${'d'.repeat(64)}`,
    },
  };
  assert.equal(extractSessionToken(req as never), 'd'.repeat(64));
  assert.equal(extractCookieSessionToken(req as never), 'c'.repeat(64));
  const cookieOnly = { headers: { cookie: `${SESSION_COOKIE}=${'e'.repeat(64)}` } };
  assert.equal(extractSessionToken(cookieOnly as never), 'e'.repeat(64));
  assert.equal(extractSessionToken({ headers: {} } as never), null);
});

test('Secure attribute follows production flag, req.secure and forwarded HTTPS proto', () => {
  assert.equal(shouldUseSecureCookie({ secure: false, headers: {} } as never, false), false);
  assert.equal(shouldUseSecureCookie({ secure: false, headers: {} } as never, true), true);
  assert.equal(shouldUseSecureCookie({ secure: true, headers: {} } as never, false), true);
  assert.equal(
    shouldUseSecureCookie({ secure: false, headers: { 'x-forwarded-proto': 'https' } } as never, false),
    true,
  );
  assert.equal(
    shouldUseSecureCookie({ secure: false, headers: { 'x-forwarded-proto': 'http' } } as never, false),
    false,
  );
});

test('sliding renewal rotates near-expiry sessions and leaves fresh sessions alone', async () => {
  const reg = await registerUser({ email: 'cookie@example.com', password: 'password123' });
  assert.equal(reg.ok, true);
  if (!reg.ok) return;
  const session = await createSession(reg.user.uid);

  // Fresh session: no rotation.
  const fresh = await rotateSessionIfNeeded(session.token);
  assert.ok(fresh);
  assert.equal(fresh!.rotated, false);
  assert.equal(fresh!.token, session.token);

  // Near expiry (3 days left): new token issued and old one revoked.
  const nearExpiry = Date.parse(session.expiresAt) - 3 * 86_400_000;
  const rotated = await rotateSessionIfNeeded(session.token, nearExpiry);
  assert.ok(rotated);
  assert.equal(rotated!.rotated, true);
  assert.notEqual(rotated!.token, session.token);
  // The presented token stays valid through its natural expiry so the
  // in-flight request that triggered rotation is not logged out.
  assert.ok(await getSession(session.token));
  assert.equal((await getSession(rotated!.token))?.user.uid, reg.user.uid);

  // Middleware sets a fresh cookie for an expiring cookie session.
  const expiring = await createSession(reg.user.uid);
  // Force the user's sessions near expiry directly in the store.
  await getDb()
    .sql.run('UPDATE auth_sessions SET expires_at = ? WHERE uid = ?', [
      new Date(Date.now() + 2 * 86_400_000).toISOString(),
      reg.user.uid,
    ]);
  const req = { headers: { cookie: `${SESSION_COOKIE}=${expiring.token}` } };
  const res = fakeRes();
  await refreshSessionCookieIfNeeded(req as never, res as never, false);
  assert.equal(res.setCookie.length, 1);
  assert.match(res.setCookie[0], new RegExp(`^${SESSION_COOKIE}=`));

  // Bearer-token clients never receive a Set-Cookie header.
  const bearerReq = {
    headers: {
      cookie: `${SESSION_COOKIE}=${expiring.token}`,
      authorization: `Bearer ${rotated!.token}`,
    },
  };
  const bearerRes = fakeRes();
  await refreshSessionCookieIfNeeded(bearerReq as never, bearerRes as never, false);
  assert.equal(bearerRes.setCookie.length, 0);

  await revokeSession(rotated!.token);
});

test.after(() => {
  resetDbForTests();
  try {
    fs.rmSync(process.env.THREADGLASS_DB_PATH!, { force: true });
    fs.rmSync(`${process.env.THREADGLASS_DB_PATH!}-wal`, { force: true });
    fs.rmSync(`${process.env.THREADGLASS_DB_PATH!}-shm`, { force: true });
  } catch {
    // ignore cleanup errors
  }
});
