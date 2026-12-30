/**
 * Pure HTTP hardening helpers used by the Express server. Kept free of
 * Express/runtime imports so they can be unit-tested directly with tsx.
 */

export interface SecurityHeaderOptions {
  production?: boolean;
  /** True only in local development, where the Vite dev preamble and HMR websocket must run. */
  dev?: boolean;
  /** Optional extra connect-src origins (space separated origins). */
  extraConnectSrc?: string;
  /** Optional extra script-src sources (e.g. CSP hashes for inline JSON-LD). */
  extraScriptSrc?: string;
}

export function buildSecurityHeaders(
  options: SecurityHeaderOptions = {},
): Record<string, string> {
  const production = Boolean(options.production);
  const dev = Boolean(options.dev);
  const headers: Record<string, string> = {
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    'Cross-Origin-Opener-Policy': 'same-origin-allow-popups',
    'X-DNS-Prefetch-Control': 'off',
    'X-Permitted-Cross-Domain-Policies': 'none',
  };
  if (production) {
    headers['Strict-Transport-Security'] = 'max-age=31536000; includeSubDomains';
  }
  // CSP ships in every environment (dev/staging included); only HSTS is
  // production-gated.
  {
    const connectSrc = ["'self'"];
    if (options.extraConnectSrc) connectSrc.push(options.extraConnectSrc);
    const scriptSrc = ["'self'"];
    if (options.extraScriptSrc) scriptSrc.push(options.extraScriptSrc);
    if (dev) {
      // Local development only: the Vite React Refresh preamble is an inline
      // script and HMR talks over a websocket. Production/staging CSP stays strict.
      scriptSrc.push("'unsafe-inline'");
      connectSrc.push('ws:', 'wss:');
    }
    headers['Content-Security-Policy'] = [
      "default-src 'self'",
      `script-src ${scriptSrc.join(' ')}`,
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com data:",
      "img-src 'self' data: blob:",
      `connect-src ${connectSrc.join(' ')}`,
      "frame-src 'none'",
      "worker-src 'self' blob:",
      "object-src 'none'",
      "base-uri 'self'",
      "form-action 'self'",
      "frame-ancestors 'none'",
    ].join('; ');
  }
  return headers;
}

export function isStateChangingMethod(method: string | undefined): boolean {
  const upper = String(method ?? 'GET').toUpperCase();
  return !(upper === 'GET' || upper === 'HEAD' || upper === 'OPTIONS');
}

/**
 * Blocks cross-site browser state-changing requests to /api.
 * Requests without an Origin header (curl, server-to-server, some same-origin
 * navigations) are allowed through; browsers always attach Origin on
 * cross-origin fetch/XHR POSTs.
 */
export function isAllowedRequestOrigin(
  origin: string | null | undefined,
  host: string | null | undefined,
  appUrl?: string | null,
): boolean {
  if (!origin) return true;
  const trimmed = origin.trim();
  if (!trimmed || trimmed === 'null') return false;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return false;
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') return false;

  // When APP_URL is configured it is the authoritative origin allowlist:
  // compare scheme + host + port, never fall back to the attacker-supplied
  // Host header.
  if (appUrl) {
    try {
      const allowed = new URL(appUrl);
      if (allowed.protocol !== 'https:' && allowed.protocol !== 'http:') return false;
      return parsed.origin.toLowerCase() === allowed.origin.toLowerCase();
    } catch {
      return false;
    }
  }

  // Without APP_URL there is no configured allowlist, so the origin is pinned
  // to loopback development origins only. The request Host header is
  // attacker-influenced and is never used to decide origin equality.
  if (parsed.protocol !== 'http:') return false;
  return /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/.test(parsed.host.toLowerCase());
}

/**
 * Parse a positive integer environment variable. Invalid, empty, out-of-range
 * or non-integer values fall back to the caller's safe default.
 */
export function parsePositiveIntEnv(
  name: string,
  fallback: number,
  options: { min?: number; max?: number; env?: Record<string, string | undefined> } = {},
): number {
  const env = options.env ?? process.env;
  const raw = env[name];
  if (raw === undefined || raw.trim() === '') return fallback;
  const parsed = Number(raw);
  const min = options.min ?? 1;
  const max = options.max ?? Number.MAX_SAFE_INTEGER;
  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < min || parsed > max) {
    return fallback;
  }
  return parsed;
}

/** Strict-ish boolean flag parser: 1/true/yes/on and 0/false/no/off. */
export function parseBooleanFlag(value: string | undefined): boolean | undefined {
  if (value === undefined) return undefined;
  const normalized = value.trim().toLowerCase();
  if (!normalized) return undefined;
  if (['1', 'true', 'yes', 'on'].includes(normalized)) return true;
  if (['0', 'false', 'no', 'off'].includes(normalized)) return false;
  return undefined;
}

export interface RateLimitDecision {
  allowed: boolean;
  limit: number;
  remaining: number;
  retryAfterSeconds: number;
  resetAt: number;
}

/**
 * In-memory fixed-window limiter with bounded key cardinality. Suitable for a
 * single instance; swap for a shared store (Redis) when horizontally scaling.
 */
export class FixedWindowRateLimiter {
  private buckets = new Map<string, { prev: number; cur: number; start: number }>();
  constructor(
    public readonly limit: number,
    public readonly windowMs: number,
    private readonly maxKeys = 10_000,
  ) {}

  private windowAt(bucket: { prev: number; cur: number; start: number }, now: number): void {
    // Slide the window counter forward: the previous window's count decays as
    // the current window progresses so a burst straddling the boundary is
    // carried into the next window instead of resetting to zero.
    const elapsed = now - bucket.start;
    if (elapsed >= this.windowMs) {
      const whole = Math.floor(elapsed / this.windowMs);
      bucket.start = bucket.start + whole * this.windowMs;
      bucket.prev = whole > 1 ? 0 : bucket.cur;
      bucket.cur = 0;
    }
  }

  private effective(bucket: { prev: number; cur: number; start: number }, now: number): number {
    this.windowAt(bucket, now);
    const elapsed = Math.max(0, now - bucket.start);
    const decay = Math.max(0, 1 - elapsed / this.windowMs);
    return bucket.prev * decay + bucket.cur;
  }

  check(key: string, now: number = Date.now()): RateLimitDecision {
    // Reap expired windows before enforcing the key cap, then never evict a
    // live bucket. Once the map is full of live keys, new keys share a single
    // overflow bucket so a key flood cannot reset legitimate users' budgets.
    if (this.buckets.size >= this.maxKeys) this.prune(now);
    let effectiveKey = key;
    let bucket = this.buckets.get(effectiveKey);
    if (!bucket) {
      if (this.buckets.size >= this.maxKeys) {
        if (this.buckets.size >= this.maxKeys + 1) {
          // No room even for the shared overflow bucket: reject cleanly instead
          // of growing without bound.
          return {
            allowed: false,
            limit: this.limit,
            remaining: 0,
            retryAfterSeconds: Math.max(1, Math.ceil(this.windowMs / 1000)),
            resetAt: now + this.windowMs,
          };
        }
        effectiveKey = '__overflow__';
        bucket = this.buckets.get(effectiveKey);
      }
      if (!bucket) {
        bucket = { prev: 0, cur: 0, start: now };
        this.buckets.set(effectiveKey, bucket);
      }
    }
    let score = this.effective(bucket, now);
    let resetAt = bucket.start + this.windowMs;
    if (score >= this.limit && effectiveKey === '__overflow__' && !this.buckets.has(key)) {
      // The shared overflow bucket is saturated by a key flood: give this
      // first-time key its own budget instead of sharing the exhausted bucket,
      // evicting saturated buckets first so live legitimate budgets survive.
      this.prune(now);
      while (this.buckets.size >= this.maxKeys + 1) {
        const victim = this.pickSaturated(now) ?? this.oldestOverall(now);
        if (!victim) break;
        this.buckets.delete(victim);
      }
      effectiveKey = key;
      bucket = { prev: 0, cur: 0, start: now };
      this.buckets.set(effectiveKey, bucket);
      score = this.effective(bucket, now);
      resetAt = bucket.start + this.windowMs;
    }
    if (score >= this.limit) {
      return {
        allowed: false,
        limit: this.limit,
        remaining: 0,
        retryAfterSeconds: Math.max(1, Math.ceil((resetAt - now) / 1000)),
        resetAt,
      };
    }
    bucket.cur += 1;
    return {
      allowed: true,
      limit: this.limit,
      remaining: Math.max(0, this.limit - Math.ceil(score + 1)),
      retryAfterSeconds: 0,
      resetAt,
    };
  }

  reset(key?: string): void {
    if (key === undefined) this.buckets.clear();
    else this.buckets.delete(key);
  }

  get size(): number {
    return this.buckets.size;
  }

  private prune(now: number): void {
    for (const [key, bucket] of this.buckets) {
      if (now >= bucket.start + this.windowMs) this.buckets.delete(key);
    }
  }

  private pickSaturated(now: number): string | null {
    let oldestKey: string | null = null;
    let oldestStart = Infinity;
    for (const [key, bucket] of this.buckets) {
      if (this.effective(bucket, now) >= this.limit && bucket.start < oldestStart) {
        oldestStart = bucket.start;
        oldestKey = key;
      }
    }
    return oldestKey;
  }

  private oldestOverall(now: number): string | null {
    let oldestKey: string | null = null;
    let oldestStart = Infinity;
    for (const [key, bucket] of this.buckets) {
      if (bucket.start < oldestStart) {
        oldestStart = bucket.start;
        oldestKey = key;
      }
    }
    return oldestKey;
  }
}

export interface RateLimitHeaders {
  'RateLimit-Limit': string;
  'RateLimit-Remaining': string;
  'RateLimit-Reset': string;
  'Retry-After'?: string;
}

export function rateLimitHeaders(
  decision: RateLimitDecision,
  now: number = Date.now(),
): RateLimitHeaders {
  const headers: RateLimitHeaders = {
    'RateLimit-Limit': String(decision.limit),
    'RateLimit-Remaining': String(decision.remaining),
    'RateLimit-Reset': String(Math.max(0, Math.ceil((decision.resetAt - now) / 1000))),
  };
  if (!decision.allowed) headers['Retry-After'] = String(decision.retryAfterSeconds);
  return headers;
}

export function collectStartupWarnings(
  env: Record<string, string | undefined>,
): string[] {
  const warnings: string[] = [];
  const gemini = env.GEMINI_API_KEY;
  if (!gemini || gemini === 'MY_GEMINI_API_KEY') {
    warnings.push('GEMINI_API_KEY is not configured; AI Security Analyst will return 503.');
  }
  if (!env.RESEND_API_KEY && !env.EMAIL_TO) {
    // Not an error: email notifications are explicitly optional.
  } else if (!env.RESEND_API_KEY || !env.EMAIL_TO) {
    warnings.push(
      'Email notifications are partially configured: set both RESEND_API_KEY and EMAIL_TO.',
    );
  }
  const anonymousFlag = env.THREADGLASS_ALLOW_ANONYMOUS_DEMO;
  if (anonymousFlag && parseBooleanFlag(anonymousFlag) === undefined) {
    warnings.push(
      'THREADGLASS_ALLOW_ANONYMOUS_DEMO has an unrecognized value; use 1/true or 0/false.',
    );
  }
  const numericSpecs: Array<[string, number, number, number]> = [
    ['PORT', 3000, 1, 65535],
    ['API_RATE_LIMIT_PER_MIN', 240, 1, 10000],
    ['EMAIL_TICK_MS', 30000, 1000, 3600000],
    ['EMAIL_MAX_PER_HOUR', 10, 1, 1000],
    ['EMAIL_MAX_ATTEMPTS', 3, 1, 20],
    ['EMAIL_SEND_TIMEOUT_MS', 10000, 1000, 60000],
  ];
  for (const [name, fallback, min, max] of numericSpecs) {
    const raw = env[name];
    if (raw === undefined || raw.trim() === '') continue;
    const parsed = Number(raw);
    if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed < min || parsed > max) {
      warnings.push(
        `${name} is invalid; falling back to ${fallback} (valid range ${min}-${max}).`,
      );
    }
  }
  if (env.NODE_ENV !== 'production') {
    warnings.push(
      'NODE_ENV is not "production": Vite dev middleware will serve the SPA and strict HSTS headers are disabled (CSP is always on).',
    );
  } else {
    const appUrl = env.APP_URL;
    let appUrlValid = false;
    if (appUrl) {
      try {
        const parsed = new URL(appUrl);
        appUrlValid =
          (parsed.protocol === 'https:' || parsed.protocol === 'http:') &&
          Boolean(parsed.hostname);
      } catch {
        appUrlValid = false;
      }
    }
    if (!appUrlValid) {
      warnings.push(
        'APP_URL is not set to a valid absolute URL: API origin checks reject non-loopback origins.',
      );
    }
  }
  if (env.TRUST_PROXY !== '1' && env.TRUST_PROXY !== 'true') {
    warnings.push(
      'TRUST_PROXY is not enabled: behind Cloud Run or a reverse proxy all clients share one rate-limit bucket.',
    );
  } else if (!env.THREADGLASS_TRUSTED_PROXY_PEERS) {
    warnings.push(
      'TRUST_PROXY is enabled but THREADGLASS_TRUSTED_PROXY_PEERS is empty: X-Forwarded-For is ignored, so all clients share one rate-limit bucket.',
    );
  }
  return warnings;
}
