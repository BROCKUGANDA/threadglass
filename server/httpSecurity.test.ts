import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FixedWindowRateLimiter,
  buildSecurityHeaders,
  collectStartupWarnings,
  isAllowedRequestOrigin,
  isStateChangingMethod,
  parseBooleanFlag,
  parsePositiveIntEnv,
  rateLimitHeaders,
} from './httpSecurity';

test('security headers include baseline hardening and production CSP/HSTS', () => {
  const dev = buildSecurityHeaders({ production: false });
  assert.equal(dev['X-Content-Type-Options'], 'nosniff');
  assert.equal(dev['X-Frame-Options'], 'DENY');
  assert.equal(dev['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.ok(dev['Permissions-Policy']?.includes('camera=()'));
  assert.equal(dev['Strict-Transport-Security'], undefined);
  // CSP ships in every environment; only HSTS is production-gated.
  assert.ok(dev['Content-Security-Policy']?.includes("default-src 'self'"));

  const prod = buildSecurityHeaders({ production: true });
  assert.ok(prod['Strict-Transport-Security']?.includes('max-age=31536000'));
  assert.ok(prod['Content-Security-Policy']?.includes("default-src 'self'"));
  assert.ok(prod['Content-Security-Policy']?.includes("object-src 'none'"));
  assert.ok(prod['Content-Security-Policy']?.includes("frame-ancestors 'none'"));
  assert.ok(prod['Content-Security-Policy']?.includes('https://fonts.googleapis.com'));
});

test('origin guard allows same-host and APP_URL but blocks cross-site and null origins', () => {
  assert.equal(isStateChangingMethod('POST'), true);
  assert.equal(isStateChangingMethod('GET'), false);
  assert.equal(isStateChangingMethod('options'), false);

  assert.equal(isAllowedRequestOrigin(null, 'localhost:3000'), true);
  assert.equal(isAllowedRequestOrigin('http://localhost:3000', 'localhost:3000'), true);
  assert.equal(isAllowedRequestOrigin('https://evil.example', 'localhost:3000'), false);
  assert.equal(isAllowedRequestOrigin('null', 'localhost:3000'), false);
  assert.equal(isAllowedRequestOrigin('javascript:alert(1)', 'localhost:3000'), false);
  assert.equal(
    isAllowedRequestOrigin('https://app.threadglass.io', 'internal:8080', 'https://app.threadglass.io/path'),
    true,
  );
  assert.equal(isAllowedRequestOrigin('not a url', 'localhost:3000'), false);
  // APP_URL is authoritative: scheme matters and a spoofed Host cannot pass.
  assert.equal(
    isAllowedRequestOrigin('http://app.threadglass.io', 'app.threadglass.io', 'https://app.threadglass.io'),
    false,
  );
  assert.equal(
    isAllowedRequestOrigin('https://evil.example', 'evil.example', 'https://app.threadglass.io'),
    false,
  );
  // Without APP_URL, non-loopback origins are rejected: the request Host header
  // is attacker-influenced and is never used to decide origin equality.
  assert.equal(isAllowedRequestOrigin('http://app.example.com', 'app.example.com'), false);
  assert.equal(isAllowedRequestOrigin('https://app.example.com', 'app.example.com'), false);
  assert.equal(isAllowedRequestOrigin('https://evil.example', 'evil.example'), false);
});

test('parsePositiveIntEnv and parseBooleanFlag reject malformed values safely', () => {
  assert.equal(parsePositiveIntEnv('X', 240, { env: { X: '60' } }), 60);
  assert.equal(parsePositiveIntEnv('X', 240, { env: { X: 'abc' } }), 240);
  assert.equal(parsePositiveIntEnv('X', 240, { env: { X: '0' } }), 240);
  assert.equal(parsePositiveIntEnv('X', 240, { env: { X: '12.5' } }), 240);
  assert.equal(parsePositiveIntEnv('X', 240, { env: {} }), 240);
  assert.equal(parseBooleanFlag('true'), true);
  assert.equal(parseBooleanFlag('1'), true);
  assert.equal(parseBooleanFlag('FALSE'), false);
  assert.equal(parseBooleanFlag('0'), false);
  assert.equal(parseBooleanFlag('maybe'), undefined);
  assert.equal(parseBooleanFlag(undefined), undefined);
});

test('FixedWindowRateLimiter enforces limits, exposes retry-after, and resets on window rollover', () => {
  const limiter = new FixedWindowRateLimiter(2, 60_000, 100);
  const t0 = 1_000_000;
  const first = limiter.check('ip-1', t0);
  assert.equal(first.allowed, true);
  assert.equal(first.remaining, 1);
  const second = limiter.check('ip-1', t0 + 10);
  assert.equal(second.allowed, true);
  assert.equal(second.remaining, 0);
  const third = limiter.check('ip-1', t0 + 20);
  assert.equal(third.allowed, false);
  assert.equal(third.remaining, 0);
  assert.ok(third.retryAfterSeconds >= 1);
  const headers = rateLimitHeaders(third, t0 + 20);
  assert.equal(headers['RateLimit-Limit'], '2');
  assert.equal(headers['RateLimit-Remaining'], '0');
  assert.ok(Number(headers['Retry-After']) >= 1);

  // Independent keys do not interfere.
  assert.equal(limiter.check('ip-2', t0 + 30).allowed, true);
  // After window rollover the bucket resets.
  assert.equal(limiter.check('ip-1', t0 + 60_001).allowed, true);
  limiter.reset();
  assert.equal(limiter.size, 0);
});

test('FixedWindowRateLimiter bounds key cardinality under key-flood pressure', () => {
  const limiter = new FixedWindowRateLimiter(5, 60_000, 10);
  for (let i = 0; i < 50; i++) limiter.check(`key-${i}`, 1000);
  // maxKeys live buckets plus the single shared overflow bucket.
  assert.ok(limiter.size <= 11);
  // A flood of new keys must not evict or reset an existing live bucket.
  const protectedLimiter = new FixedWindowRateLimiter(2, 60_000, 3);
  assert.equal(protectedLimiter.check('legit', 1000).allowed, true);
  assert.equal(protectedLimiter.check('legit', 1001).allowed, true);
  for (let i = 0; i < 30; i++) protectedLimiter.check(`flood-${i}`, 1002);
  assert.equal(protectedLimiter.check('legit', 1003).allowed, false);
  assert.ok(protectedLimiter.size <= 4);
});

test('startup warnings flag missing configuration without leaking secrets', () => {
  const warnings = collectStartupWarnings({ NODE_ENV: 'development' });
  assert.ok(warnings.some((w) => w.includes('GEMINI_API_KEY')));
  assert.ok(warnings.some((w) => w.includes('NODE_ENV')));
  assert.ok(warnings.some((w) => w.includes('TRUST_PROXY')));

  const prodWarnings = collectStartupWarnings({
    NODE_ENV: 'production',
    APP_URL: 'https://threadglass.example.com',
    GEMINI_API_KEY: 'configured',
    TRUST_PROXY: '1',
    THREADGLASS_TRUSTED_PROXY_PEERS: '10.0.0.0/8',
    RESEND_API_KEY: 're_123',
    EMAIL_TO: 'security@example.com',
  });
  assert.equal(prodWarnings.length, 0);
  const partial = collectStartupWarnings({ NODE_ENV: 'production', GEMINI_API_KEY: 'x', TRUST_PROXY: '1', RESEND_API_KEY: 'only' });
  assert.ok(partial.some((w) => w.includes('partially configured')));
  // Production without APP_URL or with malformed numeric config must warn.
  const missingAppUrl = collectStartupWarnings({ NODE_ENV: 'production', GEMINI_API_KEY: 'x', TRUST_PROXY: '1' });
  assert.ok(missingAppUrl.some((w) => w.includes('APP_URL')));
  const badNumeric = collectStartupWarnings({
    NODE_ENV: 'development',
    GEMINI_API_KEY: 'x',
    TRUST_PROXY: '1',
    API_RATE_LIMIT_PER_MIN: 'abc',
    THREADGLASS_ALLOW_ANONYMOUS_DEMO: 'maybe',
  });
  assert.ok(badNumeric.some((w) => w.includes('API_RATE_LIMIT_PER_MIN')));
  assert.ok(badNumeric.some((w) => w.includes('THREADGLASS_ALLOW_ANONYMOUS_DEMO')));
});
