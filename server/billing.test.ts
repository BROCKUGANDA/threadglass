import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  PaystackApiError,
  createPaystackReference,
  parsePaystackWebhook,
  readPaystackConfig,
  verifyPaystackWebhookSignature,
} from './billing';

function sign(raw: string, secret: string): string {
  return createHmac('sha512', secret).update(raw).digest('hex');
}

test('Paystack config reads keys, mode, webhook fallback, and canonical app url', () => {
  const live = readPaystackConfig({
    PAYSTACK_SECRET_KEY: ' sk_live_1234567890 ',
    PAYSTACK_PUBLIC_KEY: 'pk_live_123',
    PAYSTACK_WEBHOOK_SECRET: 'whsec_test',
    APP_URL: 'https://threadglass.aiazimara.com/',
  });
  assert.equal(live.secretKey, 'sk_live_1234567890');
  assert.equal(live.publicKey, 'pk_live_123');
  assert.equal(live.webhookSecret, 'whsec_test');
  assert.equal(live.appUrl, 'https://threadglass.aiazimara.com');
  assert.equal(live.mode, 'live');
  const testMode = readPaystackConfig({ PAYSTACK_SECRET_KEY: 'sk_test_1234567890' });
  assert.equal(testMode.mode, 'test');
  // F15: a missing PAYSTACK_WEBHOOK_SECRET must fail closed, never fall back.
  assert.equal(testMode.webhookSecret, null);
  assert.equal(readPaystackConfig({}).mode, 'unconfigured');
  assert.equal(readPaystackConfig({}).appUrl, 'https://threadglass.aiazimara.com');
  assert.equal(readPaystackConfig({}).webhookSecret, null);
});

test('Paystack webhook signature verification uses HMAC-SHA512 and rejects tampering', () => {
  const secret = 'sk_test_webhook_secret';
  const raw = JSON.stringify({ event: 'charge.success', data: { reference: 'TG-1', amount: 49900 } });
  const sig = sign(raw, secret);
  assert.equal(verifyPaystackWebhookSignature(raw, sig, secret), true);
  assert.equal(verifyPaystackWebhookSignature(Buffer.from(raw), sig.toUpperCase(), secret), true);
  assert.equal(verifyPaystackWebhookSignature(`${raw} `, sig, secret), false);
  assert.equal(verifyPaystackWebhookSignature(raw, sign(raw, 'wrong_secret'), secret), false);
  assert.equal(verifyPaystackWebhookSignature(raw, undefined, secret), false);
  assert.equal(verifyPaystackWebhookSignature(raw, sig, undefined), false);
});

test('parsePaystackWebhook validates signature, JSON, and event shape', () => {
  const secret = 'whsec_paystack_test';
  const raw = JSON.stringify({
    event: 'charge.success',
    data: { reference: 'TG-ACME-001', status: 'success', amount: 49900, metadata: { tenantId: 't-acme' } },
  });
  const event = parsePaystackWebhook(raw, sign(raw, secret), secret);
  assert.equal(event.event, 'charge.success');
  assert.equal(event.data.reference, 'TG-ACME-001');
  assert.match(event.id, /^pse_[a-f0-9]{32}$/);
  assert.equal(event.rawHash.length, 64);

  assert.throws(
    () => parsePaystackWebhook(raw, sign(raw, 'wrong'), secret),
    (err: unknown) => err instanceof PaystackApiError && err.code === 'invalid_webhook_signature',
  );
  assert.throws(
    () => parsePaystackWebhook('not-json', sign('not-json', secret), secret),
    (err: unknown) => err instanceof PaystackApiError && err.code === 'invalid_webhook_payload',
  );
  assert.throws(
    () => parsePaystackWebhook(JSON.stringify({ event: 'charge.success' }), sign(JSON.stringify({ event: 'charge.success' }), secret), secret),
    (err: unknown) => err instanceof PaystackApiError && err.code === 'invalid_webhook_event',
  );
  assert.throws(
    () => parsePaystackWebhook(raw, sign(raw, secret), null),
    (err: unknown) => err instanceof PaystackApiError && err.status === 503,
  );
});

test('createPaystackReference builds unique tenant-scoped references', () => {
  const a = createPaystackReference('t-acme');
  const b = createPaystackReference('t-acme');
  assert.match(a, /^TG-TACME-[A-F0-9]{12}$/);
  assert.notEqual(a, b);
});
