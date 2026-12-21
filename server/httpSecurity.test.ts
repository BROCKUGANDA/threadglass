import test from 'node:test';
import assert from 'node:assert/strict';
import {
  FixedWindowRateLimiter,
  buildSecurityHeaders,
  collectStartupWarnings,
  isAllowedRequestOrigin,
  isStateChangingMethod,
  rateLimitHeaders,
} from './httpSecurity';

test('security headers include baseline hardening and production CSP/HSTS', () => {
  const dev = buildSecurityHeaders({ production: false });
  assert.equal(dev['X-Content-Type-Options'], 'nosniff');
  assert.equal(dev['X-Frame-Options'], 'DENY');
  assert.equal(dev['Referrer-Policy'], 'strict-origin-when-cross-origin');
  assert.ok(dev['Permissions-Policy']?.includes('camera=()'));
  assert.equal(dev['Strict-Transport-Security'], undefined);
  assert.equal(dev['Content-Security-Policy'], undefined);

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
  assert.ok(limiter.size <= 10);
});

test('startup warnings flag missing configuration without leaking secrets', () => {
  const warnings = collectStartupWarnings({ NODE_ENV: 'development' });
  assert.ok(warnings.some((w) => w.includes('GEMINI_API_KEY')));
  assert.ok(warnings.some((w) => w.includes('NODE_ENV')));
  assert.ok(warnings.some((w) => w.includes('TRUST_PROXY')));

  const prodWarnings = collectStartupWarnings({
    NODE_ENV: 'production',
    GEMINI_API_KEY: 'configured',
    TRUST_PROXY: '1',
    RESEND_API_KEY: 're_123',
    EMAIL_TO: 'security@example.com',
  });
  assert.equal(prodWarnings.length, 0);
  const partial = collectStartupWarnings({ NODE_ENV: 'production', GEMINI_API_KEY: 'x', TRUST_PROXY: '1', RESEND_API_KEY: 'only' });
  assert.ok(partial.some((w) => w.includes('partially configured')));
});
