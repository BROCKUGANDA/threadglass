/**
 * Client-side session authentication for THREADGLASS.
 *
 * Talks to the first-party /api/v1/auth endpoints backed by HttpOnly session
 * cookies — no third-party auth SDK is loaded in the browser.
 */
import { csrfTokenHeader } from './csrf';

/** JSON content type plus the double-submit CSRF header for state-changing calls. */
function authHeaders(method: string): Record<string, string> {
  return { 'Content-Type': 'application/json', ...csrfTokenHeader(method, undefined) };
}

export interface AuthUser {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  privilege: 'admin' | 'elevated' | 'standard' | 'read_only';
  platformAdmin: boolean;
  createdAt: string;
}

type AuthListener = (user: AuthUser | null) => void;

let currentUser: AuthUser | null = null;
let initialised = false;
let initPromise: Promise<AuthUser | null> | null = null;
/**
 * Bumped by explicit auth actions (sign-in, sign-up, sign-out, expiry). The
 * initial /me replay checks it so a slow bootstrap can never overwrite a
 * concurrent successful login.
 */
let explicitVersion = 0;
const listeners = new Set<AuthListener>();

const AUTH_CHANNEL_NAME = 'tg-auth-v1';
let authChannel: BroadcastChannel | null = null;

function getChannel(): BroadcastChannel | null {
  if (typeof BroadcastChannel === 'undefined') return null;
  if (!authChannel) {
    try {
      authChannel = new BroadcastChannel(AUTH_CHANNEL_NAME);
      authChannel.onmessage = (event: MessageEvent<{ type?: string }>) => {
        if (event.data?.type === 'changed') {
          // Another tab signed in/out: reconcile from the server session.
          void refreshAuthUser();
        }
      };
    } catch {
      authChannel = null;
    }
  }
  return authChannel;
}

function broadcastAuthChanged(): void {
  try {
    getChannel()?.postMessage({ type: 'changed' });
  } catch {
    // BroadcastChannel unavailable — same-tab state still works.
  }
}

function notify(): void {
  for (const listener of listeners) {
    try {
      listener(currentUser);
    } catch (error) {
      console.error('[tg-auth] listener failed', error);
    }
  }
}

function setUser(user: AuthUser | null, options: { broadcast?: boolean } = {}): void {
  currentUser = user;
  notify();
  if (options.broadcast !== false) broadcastAuthChanged();
}

async function readError(response: Response): Promise<{ error: string; code?: string }> {
  const data = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
  return {
    error: data.error || `Request failed (${response.status}).`,
    code: data.code,
  };
}

export async function ensureInitialised(): Promise<AuthUser | null> {
  if (initialised) return currentUser;
  if (!initPromise) {
    initPromise = (async () => {
      const versionAtStart = explicitVersion;
      try {
        const response = await fetch('/api/v1/auth/me', {
          credentials: 'same-origin',
          signal: AbortSignal.timeout(15_000),
        });
        if (!response.ok) return null;
        const data = (await response.json()) as { user?: AuthUser | null };
        // An explicit sign-in/out happened while /me was in flight: the explicit
        // action is authoritative; do not clobber its user.
        if (explicitVersion !== versionAtStart) return currentUser;
        currentUser = data.user ?? null;
        return currentUser;
      } catch {
        return currentUser;
      } finally {
        initialised = true;
      }
    })();
  }
  return initPromise;
}

export function getCurrentUser(): AuthUser | null {
  return currentUser;
}

export function onAuthStateChanged(
  callback: (user: AuthUser | null) => void,
): () => void {
  listeners.add(callback);
  void ensureInitialised().then(() => {
    // Always replay the latest value, not the one captured at subscription.
    if (listeners.has(callback)) callback(currentUser);
  });
  return () => {
    listeners.delete(callback);
  };
}

export async function signInWithEmail(email: string, password: string): Promise<AuthUser> {
  explicitVersion += 1;
  const response = await fetch('/api/v1/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: authHeaders('POST'),
    body: JSON.stringify({ email, password }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    const info = await readError(response);
    throw Object.assign(new Error(info.error), { status: response.status, code: info.code });
  }
  const data = (await response.json()) as { user: AuthUser };
  setUser(data.user);
  return data.user;
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName?: string,
): Promise<AuthUser> {
  explicitVersion += 1;
  const response = await fetch('/api/v1/auth/register', {
    method: 'POST',
    credentials: 'same-origin',
    headers: authHeaders('POST'),
    body: JSON.stringify({ email, password, displayName }),
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) {
    const info = await readError(response);
    throw Object.assign(new Error(info.error), { status: response.status, code: info.code });
  }
  const data = (await response.json()) as { user: AuthUser };
  setUser(data.user);
  return data.user;
}

export async function signOutUser(): Promise<void> {
  explicitVersion += 1;
  try {
    let response = await fetch('/api/v1/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: authHeaders('POST'),
      body: '{}',
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      const info = await readError(response).catch(() => ({ error: '', code: '' }));
      // CSRF bootstrap race: the rejection carries Set-Cookie csrf_token, so
      // retry once with the freshly readable cookie before giving up.
      if (info.code === 'CSRF_INVALID') {
        response = await fetch('/api/v1/auth/logout', {
          method: 'POST',
          credentials: 'same-origin',
          headers: authHeaders('POST'),
          body: '{}',
          signal: AbortSignal.timeout(10_000),
        });
      }
    }
  } catch {
    // Local sign-out must complete even if the network call fails.
  } finally {
    setUser(null);
  }
}

export async function refreshAuthUser(): Promise<AuthUser | null> {
  try {
    const response = await fetch('/api/v1/auth/me', {
      credentials: 'same-origin',
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) {
      explicitVersion += 1;
      setUser(null, { broadcast: false });
      return null;
    }
    const data = (await response.json()) as { user?: AuthUser | null };
    setUser(data.user ?? null, { broadcast: false });
    return currentUser;
  } catch {
    return currentUser;
  }
}

/**
 * Called when the server rejects a session (expired/revoked): clears the local
 * user, notifies subscribers and broadcasts a window event so the UI can open
 * the sign-in dialog instead of silently failing.
 */
export function notifyAuthExpired(): void {
  explicitVersion += 1;
  currentUser = null;
  notify();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('tg:auth-expired', { detail: { hadUser: true } }));
  }
  broadcastAuthChanged();
}

export async function testConnection(): Promise<boolean> {
  try {
    const response = await fetch('/api/v1/health', {
      credentials: 'same-origin',
      signal: AbortSignal.timeout(8_000),
    });
    return response.ok;
  } catch {
    return false;
  }
}

// --- Account lifecycle: email verification & password reset ---------------

async function postAuthJson<T>(path: string, body: unknown): Promise<T> {
  const response = await fetch(path, {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', ...(authHeaders('POST') ?? {}) },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await response.json().catch(() => ({}))) as T & { error?: string; code?: string };
  if (!response.ok) {
    throw Object.assign(new Error(data.error || `Request failed (${response.status}).`), {
      status: response.status,
      code: data.code,
    });
  }
  return data;
}

export async function sendVerificationEmail(): Promise<{ sent: boolean; verified?: boolean; message?: string }> {
  return postAuthJson('/api/v1/auth/verify-email/send', {});
}

export async function verifyEmailToken(token: string): Promise<{ verified: boolean; user?: AuthUser }> {
  const result = await postAuthJson<{ verified: boolean; user?: AuthUser }>('/api/v1/auth/verify-email/confirm', { token });
  if (result.user) setUser(result.user);
  return result;
}

export async function requestPasswordReset(email: string): Promise<{ accepted: boolean; message?: string }> {
  return postAuthJson('/api/v1/auth/password/forgot', { email });
}

export async function resetPasswordWithToken(token: string, newPassword: string): Promise<AuthUser | null> {
  explicitVersion += 1;
  const result = await postAuthJson<{ reset: boolean; user?: AuthUser | null }>('/api/v1/auth/password/reset', {
    token,
    newPassword,
  });
  if (result.user) setUser(result.user);
  return result.user ?? null;
}

export async function changePassword(currentPassword: string, newPassword: string): Promise<{ updated: boolean }> {
  return postAuthJson('/api/v1/auth/password', { currentPassword, newPassword });
}
