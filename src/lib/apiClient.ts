/**
 * Shared browser API client.
 *
 * - Sends the HttpOnly session cookie (`credentials: 'same-origin'`).
 * - Echoes the readable csrf_token cookie in X-CSRF-Token on state-changing
 *   cookie-session calls without an Authorization header (double-submit CSRF).
 * - Applies a default timeout and turns network/abort/timeout failures into
 *   friendly AppErrors.
 * - Parses the server error envelope `{ error, code, details, correlationId }`
 *   so every caller surfaces the same customer-facing message and code.
 */
import { AppError, isAbortError, isTimeoutError, toFriendlyError } from './errors';
import { notifyAuthExpired } from './authClient';
import { csrfTokenHeader, readCsrfToken } from './csrf';

export interface ApiRequestOptions {
  method?: string;
  body?: unknown;
  headers?: Record<string, string>;
  signal?: AbortSignal;
  timeoutMs?: number;
  /** Skip throwing on non-2xx and return the parsed body (used by callers that inspect status). */
  raw?: boolean;
}

export interface ApiErrorEnvelope {
  error?: string;
  code?: string;
  details?: unknown;
  correlationId?: string;
  retryable?: boolean;
  retryAfterSeconds?: number;
}

export function formatErrorDetails(details: unknown): string {
  if (!Array.isArray(details)) return '';
  return details
    .map((item) => {
      if (typeof item === 'string') return item;
      if (item && typeof item === 'object' && 'message' in item) {
        const record = item as { path?: unknown; message?: unknown };
        const path = Array.isArray(record.path) ? record.path.join('.') : '';
        const message = String(record.message ?? '');
        return path && message ? `${path}: ${message}` : message;
      }
      return String(item ?? '');
    })
    .filter(Boolean)
    .slice(0, 5)
    .join('; ');
}

export async function apiRequest<T>(path: string, options: ApiRequestOptions = {}): Promise<T> {
  return apiRequestOnce<T>(path, options, false);
}

/**
 * One attempt. The public wrapper retries once when the server answers 403
 * CSRF_INVALID because the browser had no csrf_token yet: the /api bootstrap
 * middleware attaches Set-Cookie csrf_token to that very response, so the
 * cookie lands in document.cookie and the retry can echo it. The guard runs
 * before any route handler, so the rejected attempt had no side effects.
 */
async function apiRequestOnce<T>(
  path: string,
  options: ApiRequestOptions = {},
  retried: boolean,
): Promise<T> {
  const { method = 'GET', body, headers = {}, signal, timeoutMs = 20_000, raw = false } = options;
  const tokenBefore = readCsrfToken();
  const controller = new AbortController();
  let timedOut = false;
  const timeout = window.setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  const onAbort = () => controller.abort();
  if (signal) {
    if (signal.aborted) controller.abort();
    else signal.addEventListener('abort', onAbort, { once: true });
  }

  const hasBody = body !== undefined && method !== 'GET' && method !== 'HEAD';
  let response: Response;
  try {
    response = await fetch(path, {
      method,
      credentials: 'same-origin',
      signal: controller.signal,
      headers: {
        ...(hasBody ? { 'Content-Type': 'application/json' } : {}),
        ...csrfTokenHeader(method, headers),
        ...headers,
      },
      body: hasBody ? JSON.stringify(body) : undefined,
    });
  } catch (error) {
    if (signal?.aborted) {
      throw new AppError(toFriendlyError({ code: 'aborted' }));
    }
    if (timedOut || isTimeoutError(error)) {
      throw new AppError(toFriendlyError({ code: 'timeout' }));
    }
    if (isAbortError(error)) {
      throw new AppError(toFriendlyError({ code: 'aborted' }));
    }
    throw new AppError(toFriendlyError({ code: 'network_error', message: String(error) }));
  } finally {
    window.clearTimeout(timeout);
    signal?.removeEventListener('abort', onAbort);
  }

  const text = await response.text().catch(() => '');
  let data: unknown = {};
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = {};
    }
  }
  if (!response.ok && !raw) {
    const envelope = (data && typeof data === 'object' ? data : {}) as ApiErrorEnvelope;
    // CSRF bootstrap race: the browser had no csrf_token when this call went
    // out; the rejection itself carries Set-Cookie csrf_token, so retry once
    // with the freshly readable cookie before surfacing the error.
    if (
      !retried &&
      response.status === 403 &&
      envelope.code === 'CSRF_INVALID' &&
      tokenBefore === null &&
      readCsrfToken() !== null
    ) {
      return apiRequestOnce<T>(path, options, true);
    }
    const detailText = formatErrorDetails(envelope.details);
    const rawMessage = detailText || (typeof envelope.error === 'string' ? envelope.error : '');
    const friendly = toFriendlyError({
      code: envelope.code,
      message: rawMessage,
      status: response.status,
      correlationId:
        envelope.correlationId ??
        response.headers.get('X-Correlation-Id') ??
        undefined,
      retryable: envelope.retryable,
    });
    // A rejected/expired session should return the user to the sign-in dialog
    // rather than leaving the UI in a half-signed-in state.
    if (
      response.status === 401 &&
      (envelope.code === 'auth_invalid' || envelope.code === 'auth_required')
    ) {
      notifyAuthExpired();
    }
    // Server route-level message is already customer-facing for validation
    // errors and plan messages; keep it when it is short and safe.
    if (
      rawMessage &&
      rawMessage.length <= 240 &&
      !/^\s*[{[]/.test(rawMessage) &&
      !/firebase|firestore|stack|TypeError|ReferenceError/i.test(rawMessage) &&
      (response.status === 400 || response.status === 409 || response.status === 403 || response.status === 404 || response.status === 429 || response.status === 503)
    ) {
      friendly.message = rawMessage;
    }
    throw new AppError(friendly, `${response.status} ${rawMessage}`);
  }
  return data as T;
}
