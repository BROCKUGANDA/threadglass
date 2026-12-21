import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  StripeApiError,
  encodeStripeParams,
  parseStripeEvent,
  readStripeConfig,
  verifyStripeSignature,
} from './billing';

function sign(payload: string, secret: string, timestamp: number): string {
  const sig = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');
  return `t=${timestamp},v1=${sig}`;
}

test('Stripe config reads secrets and canonical app url without exposing defaults', () => {
  const config = readStripeConfig({
    STRIPE_SECRET_KEY: ' sk_test_123 ',
    STRIPE_WEBHOOK_SECRET: 'whsec_test',
    APP_URL: 'https://threadglass.aiazimara.com/',
  });
  assert.equal(config.secretKey, 'sk_test_123');
  assert.equal(config.webhookSecret, 'whsec_test');
  assert.equal(config.appUrl, 'https://threadglass.aiazimara.com');
  assert.equal(readStripeConfig({}).secretKey, null);
  assert.equal(readStripeConfig({}).appUrl, 'https://threadglass.aiazimara.com');
});

test('encodeStripeParams serializes nested objects and arrays in Stripe bracket format', () => {
  const params = encodeStripeParams({
    mode: 'subscription',
    allow_promotion_codes: true,
    customer: undefined,
    metadata: { tenantId: 't-acme', plan: 'professional' },
    line_items: [{ price: 'price_123', quantity: 1 }],
  });
  const text = params.toString();
  assert.ok(text.includes('mode=subscription'));
  assert.ok(text.includes('allow_promotion_codes=true'));
  assert.ok(text.includes('metadata%5BtenantId%5D=t-acme'));
  assert.ok(text.includes('line_items%5B0%5D%5Bprice%5D=price_123'));
  assert.ok(!text.includes('customer='));
});

test('Stripe webhook signature verification supports valid, multi-sig, tampered, and stale requests', () => {
  const secret = 'whsec_test_secret';
  const payload = JSON.stringify({ id: 'evt_1', type: 'invoice.paid', data: { object: {} } });
  const now = 1_800_000_000;
  const header = sign(payload, secret, now);
  assert.equal(verifyStripeSignature(payload, header, secret, 300, now), true);
  assert.equal(verifyStripeSignature(payload, `t=${now},v1=deadbeef,${header}`, secret, 300, now), true);
  assert.equal(verifyStripeSignature(payload, header, 'whsec_wrong', 300, now), false);
  assert.equal(verifyStripeSignature(`${payload} `, header, secret, 300, now), false);
  assert.equal(verifyStripeSignature(payload, header, secret, 300, now + 301), false);
  assert.equal(verifyStripeSignature(payload, 'v1=' + 'a'.repeat(64), secret, 300, now), false);
  assert.equal(verifyStripeSignature(payload, undefined, secret, 300, now), false);
});

test('parseStripeEvent validates signature, JSON, and event envelope', () => {
  const secret = 'whsec_test_secret';
  const now = 1_800_000_000;
  const payload = JSON.stringify({
    id: 'evt_123',
    type: 'checkout.session.completed',
    created: now,
    data: { object: { id: 'cs_123', metadata: { tenantId: 't-acme' } } },
  });
  const event = parseStripeEvent(payload, sign(payload, secret, now), secret, now);
  assert.equal(event.id, 'evt_123');
  assert.equal(event.type, 'checkout.session.completed');
  assert.equal(event.data.object.id, 'cs_123');

  assert.throws(
    () => parseStripeEvent(payload, sign(payload, 'whsec_other', now), secret, now),
    (err: unknown) => err instanceof StripeApiError && err.code === 'invalid_webhook_signature',
  );
  assert.throws(
    () => parseStripeEvent('not-json', sign('not-json', secret, now), secret, now),
    (err: unknown) => err instanceof StripeApiError && err.code === 'invalid_webhook_payload',
  );
  assert.throws(
    () => parseStripeEvent(JSON.stringify({ id: 'evt_x' }), sign(JSON.stringify({ id: 'evt_x' }), secret, now), secret, now),
    (err: unknown) => err instanceof StripeApiError && err.code === 'invalid_webhook_event',
  );
  assert.throws(
    () => parseStripeEvent(payload, sign(payload, secret, now), null, now),
    (err: unknown) => err instanceof StripeApiError && err.status === 503,
  );
});
