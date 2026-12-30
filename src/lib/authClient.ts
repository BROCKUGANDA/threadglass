/**
 * Client-side session authentication for THREADGLASS.
 *
 * Talks to the first-party /api/v1/auth endpoints backed by HttpOnly session
 * cookies — no third-party auth SDK is loaded in the browser.
 */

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
const listeners = new Set<AuthListener>();

function notify(): void {
  for (const listener of listeners) {
    try {
      listener(currentUser);
    } catch (error) {
      console.error('[tg-auth] listener failed', error);
    }
  }
}

function setUser(user: AuthUser | null): void {
  currentUser = user;
  notify();
}

async function readError(response: Response): Promise<{ error: string; code?: string }> {
  const data = (await response.json().catch(() => ({}))) as { error?: string; code?: string };
  return {
    error: data.error || `Request failed (${response.status}).`,
    code: data.code,
  };
}

async function ensureInitialised(): Promise<AuthUser | null> {
  if (initialised) return currentUser;
  if (!initPromise) {
    initPromise = (async () => {
      try {
        const response = await fetch('/api/v1/auth/me', { credentials: 'same-origin' });
        if (!response.ok) return null;
        const data = (await response.json()) as { user?: AuthUser | null };
        currentUser = data.user ?? null;
        return currentUser;
      } catch {
        return null;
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

/**
 * Called when the server rejects a session (expired/revoked): clears the local
 * user, notifies subscribers and broadcasts a window event so the UI can open
 * the sign-in dialog instead of silently failing.
 */
export function notifyAuthExpired(): void {
  const hadUser = currentUser !== null;
  currentUser = null;
  notify();
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent('tg:auth-expired', { detail: { hadUser } }),
    );
  }
}

export function onAuthStateChanged(
  callback: (user: AuthUser | null) => void,
): () => void {
  listeners.add(callback);
  void ensureInitialised().then((user) => {
    if (listeners.has(callback)) callback(user);
  });
  return () => {
    listeners.delete(callback);
  };
}

export async function signInWithEmail(email: string, password: string): Promise<AuthUser> {
  const response = await fetch('/api/v1/auth/login', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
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
  const response = await fetch('/api/v1/auth/register', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password, displayName }),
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
  try {
    await fetch('/api/v1/auth/logout', {
      method: 'POST',
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' },
      body: '{}',
    });
  } finally {
    setUser(null);
  }
}

export async function refreshAuthUser(): Promise<AuthUser | null> {
  try {
    const response = await fetch('/api/v1/auth/me', { credentials: 'same-origin' });
    if (!response.ok) {
      setUser(null);
      return null;
    }
    const data = (await response.json()) as { user?: AuthUser | null };
    setUser(data.user ?? null);
    return currentUser;
  } catch {
    return currentUser;
  }
}

export async function testConnection(): Promise<boolean> {
  try {
    const response = await fetch('/api/v1/health', { credentials: 'same-origin' });
    return response.ok;
  } catch {
    return false;
  }
}
