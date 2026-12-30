/**
 * Double-submit CSRF contract (server: server/auth.ts).
 *
 * The server issues a readable `csrf_token` cookie and requires cookie-session
 * browsers to echo it back in `X-CSRF-Token` on state-changing `/api` calls.
 * Safe methods, `Authorization`-header API clients, cookie-less requests and
 * webhook paths are exempt server-side, so attaching the header without a live
 * session is a harmless no-op there; the session-cookie condition itself is
 * enforced server-side (the HttpOnly session cookie is not readable from JS,
 * while `csrf_token` is readable and read fresh from `document.cookie` per
 * call, so the header rides exactly the cookie-session calls that need it).
 */
export const CSRF_COOKIE_NAME = 'csrf_token';
export const CSRF_HEADER_NAME = 'X-CSRF-Token';

/** Readable csrf_token cookie value, or null outside a browser / without it. */
export function readCsrfToken(): string | null {
  if (typeof document === 'undefined') return null;
  try {
    const raw = document.cookie ?? '';
    for (const part of raw.split(';')) {
      const eq = part.indexOf('=');
      const name = (eq === -1 ? part : part.slice(0, eq)).trim();
      if (name !== CSRF_COOKIE_NAME) continue;
      const value = eq === -1 ? '' : part.slice(eq + 1).trim();
      if (value) return value;
    }
  } catch {
    return null;
  }
  return null;
}

function hasAuthorizationHeader(headers: Record<string, string> | undefined): boolean {
  if (!headers) return false;
  for (const key of Object.keys(headers)) {
    if (key.toLowerCase() === 'authorization') return true;
  }
  return false;
}

/**
 * True for methods the server treats as state-changing: POST/PUT/PATCH/DELETE
 * and anything else outside GET/HEAD/OPTIONS.
 */
export function isCsrfProtectedMethod(method: string | undefined): boolean {
  const upper = String(method ?? 'GET').toUpperCase();
  return upper !== 'GET' && upper !== 'HEAD' && upper !== 'OPTIONS';
}

/**
 * X-CSRF-Token for a state-changing cookie-session call without an
 * Authorization header, or undefined when the header must stay off
 * (safe method, Bearer client, or no readable token yet).
 */
export function csrfTokenHeader(
  method: string | undefined,
  headers: Record<string, string> | undefined,
): Record<string, string> | undefined {
  if (!isCsrfProtectedMethod(method)) return undefined;
  if (hasAuthorizationHeader(headers)) return undefined;
  const token = readCsrfToken();
  if (!token) return undefined;
  return { [CSRF_HEADER_NAME]: token };
}
