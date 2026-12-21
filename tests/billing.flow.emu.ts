import assert from 'node:assert/strict';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import {
  expireBillingIfDue,
  fulfillPaystackTransaction,
  getTenantBillingState,
  getUsageSnapshot,
  listTenantBillingEvents,
  listTenantInvoices,
  processPaystackEvent,
  saveBillingTransaction,
  saveUsageSnapshot,
  updateTenantBillingState,
  type PaystackEventEnvelope,
} from '../server/billing';
import type { NormalizedPaystackTransaction } from '../src/engine/billing';

const app = initializeApp({ projectId: 'demo-threadglass' }, 'billing-flow-test');
const db = getFirestore(app);
const tenantId = 't-acme';
const futureIso = new Date(Date.now() + 30 * 86_400_000).toISOString();
const pastIso = new Date(Date.now() - 3600_000).toISOString();
const nowIso = new Date().toISOString();

let eventSeq = 0;
function event(name: string, data: Record<string, unknown>): PaystackEventEnvelope {
  eventSeq += 1;
  const id = `evt_flow_${eventSeq}`;
  return { id, event: name, data, rawHash: id };
}

function paystackTx(overrides: Partial<NormalizedPaystackTransaction> = {}): NormalizedPaystackTransaction {
  return {
    reference: 'TG-ACME-001',
    status: 'success',
    amountMinor: 49900,
    currency: 'USD',
    channel: 'card',
    gatewayResponse: 'Approved',
    paidAt: nowIso,
    customerCode: 'CUS_ACME',
    customerEmail: 'billing@acme.test',
    cardBrand: 'visa',
    cardLast4: '4242',
    cardExpMonth: 12,
    cardExpYear: 2030,
    cardBank: 'Test Bank',
    planCode: null,
    metadata: { tenantId },
    ...overrides,
  };
}

async function seedTenant(id: string, name: string): Promise<void> {
  await db.doc(`tenants/${id}`).set({
    id,
    name,
    slug: id.replace(/^t-/, ''),
    ownerId: `owner-${id}`,
    plan: 'foundation',
    isDemo: true,
    retentionDays: 365,
    aiEnabled: true,
  });
}

async function tenantPlan(id: string): Promise<string> {
  const snap = await db.collection('tenants').doc(id).get();
  return String(snap.data()?.plan ?? '');
}

async function savePendingTransaction(params: {
  reference: string;
  tenantId: string;
  plan: 'professional' | 'enterprise';
  interval: 'month' | 'year';
  currency: 'USD' | 'NGN' | 'GHS' | 'KES' | 'ZAR';
  amountMinor: number;
  kind: 'checkout' | 'renewal' | 'change';
  fromPlan?: 'foundation' | 'professional' | 'enterprise';
}): Promise<void> {
  await saveBillingTransaction(db, {
    ...params,
    fromPlan: params.fromPlan ?? 'foundation',
    status: 'pending',
    createdBy: 'owner-uid',
    email: 'billing@acme.test',
    createdAt: new Date().toISOString(),
  });
}

async function run(): Promise<void> {
  await seedTenant(tenantId, 'Acme Security');

  // 1. Checkout transaction fulfillment activates the plan and records ledger.
  await savePendingTransaction({
    reference: 'TG-ACME-001',
    tenantId,
    plan: 'professional',
    interval: 'month',
    currency: 'USD',
    amountMinor: 49900,
    kind: 'checkout',
  });
  const fulfilled = await fulfillPaystackTransaction(db, 'TG-ACME-001', paystackTx(), {
    uid: 'owner-uid',
    source: 'app',
  });
  assert.equal(fulfilled.activated, true);
  assert.equal(fulfilled.alreadyProcessed, false);
  assert.equal(fulfilled.plan, 'professional');
  assert.equal(await tenantPlan(tenantId), 'professional');
  let state = await getTenantBillingState(db, tenantId);
  assert.equal(state.provider, 'paystack');
  assert.equal(state.status, 'active');
  assert.equal(state.plan, 'professional');
  assert.equal(state.interval, 'month');
  assert.equal(state.paystackCustomerCode, 'CUS_ACME');
  assert.equal(state.paystackReference, 'TG-ACME-001');
  assert.equal(state.paymentMethod?.last4, '4242');
  assert.equal(state.paymentMethod?.bank, 'Test Bank');
  assert.ok(state.currentPeriodEnd && Date.parse(state.currentPeriodEnd) > Date.now());
  assert.equal((await db.doc('billingCustomers/CUS_ACME').get()).data()?.tenantId, tenantId);
  assert.equal((await listTenantInvoices(db, tenantId)).length, 1);

  // 2. Duplicate fulfillment is idempotent.
  const duplicate = await fulfillPaystackTransaction(db, 'TG-ACME-001', paystackTx());
  assert.equal(duplicate.alreadyProcessed, true);
  assert.equal((await listTenantInvoices(db, tenantId)).length, 1);

  // 3. Amount/currency mismatch is rejected and logged.
  await savePendingTransaction({
    reference: 'TG-ACME-BAD',
    tenantId,
    plan: 'professional',
    interval: 'month',
    currency: 'USD',
    amountMinor: 49900,
    kind: 'checkout',
  });
  const bad = await fulfillPaystackTransaction(
    db,
    'TG-ACME-BAD',
    paystackTx({ reference: 'TG-ACME-BAD', amountMinor: 100 }),
  );
  assert.equal(bad.activated, false);
  assert.equal(bad.reason, 'amount_or_currency_mismatch');
  assert.equal((await db.doc('billingTransactions/TG-ACME-BAD').get()).data()?.status, 'verification_failed');

  // 4. Failed transaction does not activate.
  await savePendingTransaction({
    reference: 'TG-ACME-FAILED',
    tenantId,
    plan: 'enterprise',
    interval: 'month',
    currency: 'USD',
    amountMinor: 249900,
    kind: 'checkout',
  });
  const failed = await fulfillPaystackTransaction(
    db,
    'TG-ACME-FAILED',
    paystackTx({ reference: 'TG-ACME-FAILED', status: 'failed' }),
  );
  assert.equal(failed.activated, false);
  assert.equal(failed.reason, 'transaction_failed');
  assert.equal((await db.doc('billingTransactions/TG-ACME-FAILED').get()).data()?.status, 'failed');

  // 5. Renewal extends the existing period.
  const beforeRenew = await getTenantBillingState(db, tenantId);
  await savePendingTransaction({
    reference: 'TG-ACME-RENEW',
    tenantId,
    plan: 'professional',
    interval: 'month',
    currency: 'USD',
    amountMinor: 49900,
    kind: 'renewal',
  });
  const renewed = await fulfillPaystackTransaction(
    db,
    'TG-ACME-RENEW',
    paystackTx({ reference: 'TG-ACME-RENEW' }),
  );
  assert.equal(renewed.activated, true);
  state = await getTenantBillingState(db, tenantId);
  assert.ok(
    Date.parse(state.currentPeriodEnd || '') > Date.parse(beforeRenew.currentPeriodEnd || ''),
    'renewal must extend period end',
  );
  assert.equal((await listTenantInvoices(db, tenantId)).length, 2);

  // 6. Plan change transaction switches plan and resets period.
  await savePendingTransaction({
    reference: 'TG-ACME-CHANGE',
    tenantId,
    plan: 'enterprise',
    interval: 'month',
    currency: 'USD',
    amountMinor: 249900,
    kind: 'change',
    fromPlan: 'professional',
  });
  const changed = await fulfillPaystackTransaction(
    db,
    'TG-ACME-CHANGE',
    paystackTx({ reference: 'TG-ACME-CHANGE', amountMinor: 249900, cardLast4: '5555' }),
  );
  assert.equal(changed.activated, true);
  assert.equal(await tenantPlan(tenantId), 'enterprise');
  state = await getTenantBillingState(db, tenantId);
  assert.equal(state.plan, 'enterprise');
  assert.equal(state.paymentMethod?.last4, '5555');
  assert.equal((await listTenantInvoices(db, tenantId)).length, 3);

  // 7. Paystack subscription webhook binds subscription code and mapping.
  const subCreate = await processPaystackEvent(
    db,
    event('subscription.create', {
      subscription_code: 'SUB_ACME',
      status: 'active',
      customer: { customer_code: 'CUS_ACME', email: 'billing@acme.test' },
      plan: { plan_code: 'PLN_ENT_M', interval: 'monthly' },
      next_payment_date: futureIso,
    }),
  );
  assert.ok(subCreate.ledgerTypes.includes('subscription.created'));
  assert.ok(subCreate.ledgerTypes.includes('subscription.activated'));
  state = await getTenantBillingState(db, tenantId);
  assert.equal(state.paystackSubscriptionCode, 'SUB_ACME');
  assert.equal(state.paystackPlanCode, 'PLN_ENT_M');
  assert.equal((await db.doc('billingSubscriptions/SUB_ACME').get()).data()?.tenantId, tenantId);

  // 8. Non-renew schedules cancellation; enable resumes; disable cancels eventually.
  const notRenew = await processPaystackEvent(
    db,
    event('subscription.not_renew', { subscription_code: 'SUB_ACME' }),
  );
  assert.ok(notRenew.ledgerTypes.includes('subscription.cancel_scheduled'));
  assert.equal((await getTenantBillingState(db, tenantId)).cancelAtPeriodEnd, true);
  const enabled = await processPaystackEvent(
    db,
    event('subscription.enable', { subscription_code: 'SUB_ACME', status: 'active' }),
  );
  assert.ok(enabled.ledgerTypes.includes('subscription.resumed'));
  assert.equal((await getTenantBillingState(db, tenantId)).cancelAtPeriodEnd, false);

  // 9. Paid invoice update records invoice and extends the period.
  const invoicePaid = await processPaystackEvent(
    db,
    event('invoice.update', {
      invoice_code: 'INV_ACME_1',
      subscription: 'SUB_ACME',
      customer: { customer_code: 'CUS_ACME', email: 'billing@acme.test' },
      status: 'paid',
      amount: 249900,
      currency: 'USD',
      paid_at: nowIso,
      next_payment_date: futureIso,
      transaction: { reference: 'TG-ACME-CHANGE' },
      description: 'Enterprise monthly',
    }),
  );
  assert.ok(invoicePaid.ledgerTypes.includes('invoice.paid'));
  assert.ok(invoicePaid.ledgerTypes.includes('invoice.payment_succeeded'));
  assert.ok(invoicePaid.ledgerTypes.includes('subscription.renewed'));
  state = await getTenantBillingState(db, tenantId);
  assert.equal(state.status, 'active');
  const invoices = await listTenantInvoices(db, tenantId);
  assert.ok(invoices.some((inv) => inv.invoiceId === 'INV_ACME_1' && inv.status === 'paid'));

  // 10. Payment failure sets past_due + grace; subsequent paid update recovers.
  const invoiceFailed = await processPaystackEvent(
    db,
    event('invoice.payment_failed', {
      invoice_code: 'INV_ACME_2',
      subscription: 'SUB_ACME',
      customer: { customer_code: 'CUS_ACME', email: 'billing@acme.test' },
      status: 'open',
      amount: 249900,
      currency: 'USD',
    }),
  );
  assert.ok(invoiceFailed.ledgerTypes.includes('invoice.payment_failed'));
  state = await getTenantBillingState(db, tenantId);
  assert.equal(state.status, 'past_due');
  assert.ok(state.graceUntil);
  const recovered = await processPaystackEvent(
    db,
    event('invoice.update', {
      invoice_code: 'INV_ACME_2',
      subscription: 'SUB_ACME',
      customer: { customer_code: 'CUS_ACME', email: 'billing@acme.test' },
      status: 'paid',
      amount: 249900,
      currency: 'USD',
      paid_at: nowIso,
      next_payment_date: futureIso,
      transaction: { reference: 'TG-ACME-CHANGE' },
    }),
  );
  assert.ok(recovered.ledgerTypes.includes('invoice.paid'));
  state = await getTenantBillingState(db, tenantId);
  assert.equal(state.status, 'active');

  // 11. Charge failure marks pending renewal failed and logs events.
  await savePendingTransaction({
    reference: 'TG-ACME-RENEW-FAIL',
    tenantId,
    plan: 'enterprise',
    interval: 'month',
    currency: 'USD',
    amountMinor: 249900,
    kind: 'renewal',
  });
  const chargeFailed = await processPaystackEvent(
    db,
    event('charge.failed', {
      reference: 'TG-ACME-RENEW-FAIL',
      amount: 249900,
      currency: 'USD',
      channel: 'card',
      gateway_response: 'Declined',
      status: 'failed',
      metadata: { tenantId, plan: 'enterprise', interval: 'month' },
    }),
  );
  assert.ok(chargeFailed.ledgerTypes.includes('payment.failed'));
  assert.equal((await db.doc('billingTransactions/TG-ACME-RENEW-FAIL').get()).data()?.status, 'failed');
  assert.equal((await getTenantBillingState(db, tenantId)).status, 'past_due');
  await processPaystackEvent(
    db,
    event('invoice.update', {
      invoice_code: 'INV_ACME_2',
      subscription: 'SUB_ACME',
      customer: { customer_code: 'CUS_ACME', email: 'billing@acme.test' },
      status: 'paid',
      amount: 249900,
      currency: 'USD',
      paid_at: nowIso,
      next_payment_date: futureIso,
      transaction: { reference: 'TG-ACME-CHANGE' },
    }),
  );
  assert.equal((await getTenantBillingState(db, tenantId)).status, 'active');

  // 12. Refund and dispute webhooks are recorded.
  const refund = await processPaystackEvent(
    db,
    event('refund.processed', { amount: 1000, currency: 'USD', reference: 'TG-ACME-CHANGE', status: 'processed' }),
  );
  assert.ok(refund.ledgerTypes.includes('refund.created'));
  const dispute = await processPaystackEvent(
    db,
    event('charge.dispute.create', { amount: 1000, currency: 'USD', reference: 'TG-ACME-CHANGE' }),
  );
  assert.ok(dispute.ledgerTypes.includes('dispute.created'));
  const disputeClosed = await processPaystackEvent(
    db,
    event('charge.dispute.resolve', { amount: 1000, currency: 'USD', reference: 'TG-ACME-CHANGE', resolution: 'merchant_accepted' }),
  );
  assert.ok(disputeClosed.ledgerTypes.includes('dispute.closed'));

  // 13. Subscription disable cancels the subscription; expiry downgrades at period end.
  const disabled = await processPaystackEvent(
    db,
    event('subscription.disable', { subscription_code: 'SUB_ACME' }),
  );
  assert.ok(disabled.ledgerTypes.includes('subscription.disabled'));
  state = await getTenantBillingState(db, tenantId);
  assert.equal(state.status, 'canceled');
  assert.equal(state.plan, 'enterprise');
  assert.equal(await tenantPlan(tenantId), 'enterprise');
  await updateTenantBillingState(db, tenantId, { currentPeriodEnd: pastIso });
  const expired = await expireBillingIfDue(db, tenantId);
  assert.equal(expired.plan, 'foundation');
  assert.equal(await tenantPlan(tenantId), 'foundation');

  // 14. Trial expiry reverts to Foundation and logs trial_expired + plan.downgraded.
  const trialTenant = 't-trial';
  await seedTenant(trialTenant, 'Trial Security');
  await db.doc(`tenants/${trialTenant}`).set({ plan: 'professional' }, { merge: true });
  await updateTenantBillingState(db, trialTenant, {
    provider: 'trial',
    status: 'trialing',
    plan: 'professional',
    interval: 'month',
    trialUsed: true,
    trialEndsAt: pastIso,
    currentPeriodStart: pastIso,
    currentPeriodEnd: pastIso,
  });
  await expireBillingIfDue(db, trialTenant);
  assert.equal(await tenantPlan(trialTenant), 'foundation');
  const trialEvents = await listTenantBillingEvents(db, trialTenant);
  assert.ok(trialEvents.some((e) => e.type === 'subscription.trial_expired'));
  assert.ok(trialEvents.some((e) => e.type === 'plan.downgraded'));

  // 15. charge.success webhook fallback activates a tenant without a pre-created transaction.
  const webhookTenant = 't-webhook';
  await seedTenant(webhookTenant, 'Webhook Security');
  const chargeSuccess = await processPaystackEvent(
    db,
    event('charge.success', {
      reference: 'TG-WEB-001',
      status: 'success',
      amount: 49900,
      currency: 'USD',
      channel: 'card',
      gateway_response: 'Approved',
      paid_at: nowIso,
      customer: { customer_code: 'CUS_WEB', email: 'web@acme.test' },
      authorization: { card_type: 'visa', last4: '1111', exp_month: 12, exp_year: 2030 },
      metadata: { tenantId: webhookTenant, plan: 'professional', interval: 'month' },
    }),
  );
  assert.ok(chargeSuccess.ledgerTypes.includes('payment.succeeded'));
  assert.equal(await tenantPlan(webhookTenant), 'professional');
  const webhookState = await getTenantBillingState(db, webhookTenant);
  assert.equal(webhookState.provider, 'paystack');
  assert.equal(webhookState.status, 'active');
  assert.equal(webhookState.paystackCustomerCode, 'CUS_WEB');

  // 16. Unknown events are ignored; unresolved tenants are recorded.
  const unknown = await processPaystackEvent(db, event('some.unknown.event', { id: 'x' }));
  assert.equal(unknown.outcome, 'ignored');
  const orphan: PaystackEventEnvelope = {
    id: 'evt_orphan',
    event: 'subscription.disable',
    data: { subscription_code: 'SUB_UNKNOWN' },
    rawHash: 'orphan',
  };
  const unresolved = await processPaystackEvent(db, orphan);
  assert.equal(unresolved.outcome, 'tenant_not_found');
  assert.equal((await db.doc('paystackEvents/evt_orphan').get()).data()?.status, 'unresolved');

  // 17. Usage snapshots persist and read back.
  await saveUsageSnapshot(db, tenantId, { identities: 48, rules: 5, members: 2, tenants: 1, aiQueries: 3 });
  const usage = await getUsageSnapshot(db, tenantId);
  assert.equal(usage.identities, 48);
  assert.equal(usage.rules, 5);
  assert.equal(usage.aiQueries, 3);

  // 18. Ledger contains every commercial flow emitted above.
  const ledger = await listTenantBillingEvents(db, tenantId);
  const types = new Set(ledger.map((entry) => entry.type));
  for (const expected of [
    'payment.succeeded',
    'checkout.completed',
    'subscription.created',
    'subscription.activated',
    'subscription.renewed',
    'plan.changed',
    'subscription.cancel_scheduled',
    'subscription.resumed',
    'invoice.paid',
    'invoice.payment_succeeded',
    'invoice.payment_failed',
    'payment.failed',
    'subscription.canceled',
    'subscription.disabled',
    'plan.downgraded',
    'checkout.verification_failed',
    'refund.created',
    'dispute.created',
    'dispute.closed',
  ]) {
    assert.ok(types.has(expected as never), `missing ledger event ${expected}`);
  }
  assert.ok(ledger.length >= 25);

  console.log('PASS: Paystack billing webhook and lifecycle flows');
}

run()
  .catch((err) => {
    console.error('FAIL: billing flow test', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await deleteApp(app);
  });
