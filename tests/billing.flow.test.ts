import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { createMemoryDb, FieldValue } from '../server/store';
import {
  expireBillingIfDue,
  fulfillPaystackTransaction,
  getTenantBillingState,
  listTenantInvoices,
  parsePaystackWebhook,
  saveBillingTransaction,
  updateTenantBillingState,
} from '../server/billing';
import type { NormalizedPaystackTransaction } from '../src/engine/billing';

function paidTransaction(overrides: Partial<NormalizedPaystackTransaction> = {}): NormalizedPaystackTransaction {
  return {
    reference: 'TG-TEST-REF',
    status: 'success',
    amountMinor: 49900,
    currency: 'USD',
    channel: 'card',
    gatewayResponse: 'Approved',
    paidAt: new Date().toISOString(),
    customerCode: 'CUS_1',
    customerEmail: 'owner@example.com',
    cardBrand: 'visa',
    cardLast4: '4081',
    cardExpMonth: 12,
    cardExpYear: 2030,
    cardBank: 'Test Bank',
    planCode: 'PLN_1',
    invoiceCode: null,
    metadata: { tenantId: 't-acme' },
    ...overrides,
  };
}

async function seedTenant() {
  const db = createMemoryDb();
  await db.collection('tenants').doc('t-acme').set({
    id: 't-acme',
    name: 'Acme',
    slug: 'acme',
    ownerId: 'u-owner',
    plan: 'foundation',
    createdAt: FieldValue.serverTimestamp(),
  });
  await saveBillingTransaction(db, {
    reference: 'TG-TEST-REF',
    tenantId: 't-acme',
    plan: 'professional',
    interval: 'month',
    currency: 'USD',
    amountMinor: 49900,
    kind: 'checkout',
    fromPlan: 'foundation',
    status: 'pending',
    createdBy: 'u-owner',
    email: 'owner@example.com',
    createdAt: new Date().toISOString(),
  });
  return db;
}

test('successful Paystack fulfillment activates the plan, records invoice and is idempotent', async () => {
  const db = await seedTenant();
  const first = await fulfillPaystackTransaction(db, 'TG-TEST-REF', paidTransaction(), {
    uid: 'u-owner',
    source: 'app',
  });
  assert.equal(first.activated, true);
  assert.equal(first.alreadyProcessed, false);
  assert.equal(first.plan, 'professional');

  const tenant = await db.collection('tenants').doc('t-acme').get();
  assert.equal(tenant.data()?.plan, 'professional');
  const billing = await getTenantBillingState(db, 't-acme');
  assert.equal(billing.status, 'active');
  assert.equal(billing.provider, 'paystack');
  assert.equal(billing.plan, 'professional');
  assert.ok(billing.currentPeriodEnd && Date.parse(billing.currentPeriodEnd) > Date.now());

  const invoices = await listTenantInvoices(db, 't-acme');
  assert.equal(invoices.length, 1);
  assert.equal(invoices[0].amountPaid, 49900);
  assert.equal(invoices[0].status, 'paid');

  const second = await fulfillPaystackTransaction(db, 'TG-TEST-REF', paidTransaction());
  assert.equal(second.activated, true);
  assert.equal(second.alreadyProcessed, true);
  assert.equal((await listTenantInvoices(db, 't-acme')).length, 1);
});

test('fulfillment rejects amount or currency mismatches and never activates the plan', async () => {
  const db = await seedTenant();
  const mismatch = await fulfillPaystackTransaction(
    db,
    'TG-TEST-REF',
    paidTransaction({ amountMinor: 100 }),
  );
  assert.equal(mismatch.activated, false);
  assert.equal(mismatch.reason, 'amount_or_currency_mismatch');
  assert.equal((await db.collection('tenants').doc('t-acme').get()).data()?.plan, 'foundation');
  assert.equal((await listTenantInvoices(db, 't-acme')).length, 0);

  const db2 = await seedTenant();
  const currencyMismatch = await fulfillPaystackTransaction(
    db2,
    'TG-TEST-REF',
    paidTransaction({ currency: 'NGN' }),
  );
  assert.equal(currencyMismatch.activated, false);
  assert.equal(currencyMismatch.reason, 'amount_or_currency_mismatch');
});

test('renewal extends the existing period and failed transactions do not activate', async () => {
  const db = await seedTenant();
  await fulfillPaystackTransaction(db, 'TG-TEST-REF', paidTransaction());
  const before = await getTenantBillingState(db, 't-acme');
  const beforeEnd = Date.parse(String(before.currentPeriodEnd));

  await saveBillingTransaction(db, {
    reference: 'TG-TEST-RENEW',
    tenantId: 't-acme',
    plan: 'professional',
    interval: 'month',
    currency: 'USD',
    amountMinor: 49900,
    kind: 'renewal',
    fromPlan: 'professional',
    status: 'pending',
    createdBy: 'u-owner',
    email: 'owner@example.com',
    createdAt: new Date().toISOString(),
  });
  const renewed = await fulfillPaystackTransaction(
    db,
    'TG-TEST-RENEW',
    paidTransaction({ reference: 'TG-TEST-RENEW' }),
  );
  assert.equal(renewed.activated, true);
  const after = await getTenantBillingState(db, 't-acme');
  assert.ok(Date.parse(String(after.currentPeriodEnd)) > beforeEnd);
  assert.equal(after.plan, 'professional');

  await saveBillingTransaction(db, {
    reference: 'TG-TEST-FAIL',
    tenantId: 't-acme',
    plan: 'enterprise',
    interval: 'month',
    currency: 'USD',
    amountMinor: 249900,
    kind: 'change',
    fromPlan: 'professional',
    status: 'pending',
    createdBy: 'u-owner',
    email: 'owner@example.com',
    createdAt: new Date().toISOString(),
  });
  const failed = await fulfillPaystackTransaction(
    db,
    'TG-TEST-FAIL',
    paidTransaction({ reference: 'TG-TEST-FAIL', status: 'failed' }),
  );
  assert.equal(failed.activated, false);
  assert.equal((await getTenantBillingState(db, 't-acme')).plan, 'professional');
});

test('expired trials and lapsed subscriptions revert the workspace to Foundation', async () => {
  const db = await seedTenant();
  await updateTenantBillingState(db, 't-acme', {
    provider: 'trial',
    status: 'trialing',
    plan: 'professional',
    interval: 'month',
    trialUsed: true,
    currentPeriodEnd: new Date(Date.now() - 60_000).toISOString(),
  });
  await db.collection('tenants').doc('t-acme').set({ plan: 'professional' }, { merge: true });
  const expired = await expireBillingIfDue(db, 't-acme');
  assert.equal(expired.plan, 'foundation');
  assert.equal(expired.status, 'canceled');
  assert.equal((await db.collection('tenants').doc('t-acme').get()).data()?.plan, 'foundation');

  // Active subscription within grace / period is left untouched.
  await updateTenantBillingState(db, 't-acme', {
    provider: 'paystack',
    status: 'active',
    plan: 'enterprise',
    interval: 'month',
    currentPeriodEnd: new Date(Date.now() + 86_400_000).toISOString(),
  });
  const active = await expireBillingIfDue(db, 't-acme');
  assert.equal(active.plan, 'enterprise');
});

test('Paystack webhook signatures are verified with HMAC-SHA512', () => {
  const secret = 'sk_test_webhook_secret';
  const body = Buffer.from(JSON.stringify({ event: 'charge.success', data: { reference: 'TG-1' } }));
  const signature = createHmac('sha512', secret).update(body).digest('hex');
  const parsed = parsePaystackWebhook(body, signature, secret);
  assert.equal(parsed.id.length > 0, true);
  assert.equal(parsed.event, 'charge.success');

  assert.throws(() => parsePaystackWebhook(body, 'deadbeef', secret));
  assert.throws(() => parsePaystackWebhook(body, signature, null));
});
