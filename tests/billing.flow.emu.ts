import assert from 'node:assert/strict';
import { deleteApp, initializeApp } from 'firebase-admin/app';
import { getFirestore } from 'firebase-admin/firestore';
import {
  getTenantBillingState,
  getUsageSnapshot,
  listTenantBillingEvents,
  listTenantInvoices,
  processStripeEvent,
  saveUsageSnapshot,
  type StripeEventEnvelope,
} from '../server/billing';

const app = initializeApp({ projectId: 'demo-threadglass' }, 'billing-flow-test');
const db = getFirestore(app);
const tenantId = 't-acme';
const futureUnix = Math.floor(Date.now() / 1000) + 30 * 86400;
const pastUnix = Math.floor(Date.now() / 1000) - 3600;

let eventSeq = 0;
function event(type: string, object: Record<string, unknown>): StripeEventEnvelope {
  eventSeq += 1;
  return {
    id: `evt_flow_${eventSeq}`,
    type,
    created: Math.floor(Date.now() / 1000),
    data: { object },
  };
}

async function tenantPlan(): Promise<string> {
  const snap = await db.collection('tenants').doc(tenantId).get();
  return String(snap.data()?.plan ?? '');
}

async function run(): Promise<void> {
  await db.doc(`tenants/${tenantId}`).set({
    id: tenantId,
    name: 'Acme Security',
    slug: 'acme-security',
    ownerId: 'owner-uid',
    plan: 'foundation',
    isDemo: true,
    retentionDays: 365,
    aiEnabled: true,
  });

  // 1. Checkout completed activates Stripe ownership and persists mappings.
  const checkout = await processStripeEvent(
    db,
    event('checkout.session.completed', {
      id: 'cs_flow_1',
      customer: 'cus_flow_1',
      subscription: 'sub_flow_1',
      amount_total: 49900,
      customer_details: { email: 'billing@acme.test' },
      metadata: { tenantId, plan: 'professional', interval: 'month' },
    }),
  );
  assert.equal(checkout.tenantId, tenantId);
  assert.deepEqual(checkout.ledgerTypes, ['checkout.session.completed']);
  assert.equal(await tenantPlan(), 'professional');
  let state = await getTenantBillingState(db, tenantId);
  assert.equal(state.provider, 'stripe');
  assert.equal(state.status, 'active');
  assert.equal(state.stripeCustomerId, 'cus_flow_1');
  assert.equal(state.stripeSubscriptionId, 'sub_flow_1');
  assert.equal((await db.doc('billingCustomers/cus_flow_1').get()).data()?.tenantId, tenantId);
  assert.equal((await db.doc('billingSubscriptions/sub_flow_1').get()).data()?.tenantId, tenantId);

  // 2. Subscription created/updated emits lifecycle events.
  const subCreated = await processStripeEvent(
    db,
    event('customer.subscription.created', {
      id: 'sub_flow_1',
      customer: 'cus_flow_1',
      status: 'trialing',
      current_period_start: Math.floor(Date.now() / 1000),
      current_period_end: futureUnix,
      trial_end: futureUnix,
      cancel_at_period_end: false,
      metadata: { tenantId, plan: 'professional', interval: 'month' },
      items: { data: [{ price: { id: 'price_pro_month', recurring: { interval: 'month' } } }] },
    }),
  );
  assert.ok(subCreated.ledgerTypes.includes('subscription.created'));
  state = await getTenantBillingState(db, tenantId);
  assert.equal(state.status, 'trialing');
  assert.ok(state.trialEndsAt);

  const activated = await processStripeEvent(
    db,
    event('customer.subscription.updated', {
      id: 'sub_flow_1',
      customer: 'cus_flow_1',
      status: 'active',
      current_period_start: Math.floor(Date.now() / 1000),
      current_period_end: futureUnix,
      cancel_at_period_end: false,
      metadata: { tenantId, plan: 'professional', interval: 'month' },
      items: { data: [{ price: { id: 'price_pro_month', recurring: { interval: 'month' } } }] },
    }),
  );
  assert.ok(activated.ledgerTypes.includes('subscription.updated'));
  assert.ok(activated.ledgerTypes.includes('subscription.activated'));
  assert.equal((await getTenantBillingState(db, tenantId)).status, 'active');

  // 3. Duplicate delivery is idempotent.
  const replay = event('customer.subscription.updated', {
    id: 'sub_flow_1',
    customer: 'cus_flow_1',
    status: 'active',
    current_period_end: futureUnix,
    metadata: { tenantId, plan: 'professional', interval: 'month' },
  });
  const replayFirst = await processStripeEvent(db, replay);
  assert.equal(replayFirst.duplicate, false);
  const replayAgain = await processStripeEvent(db, replay);
  assert.equal(replayAgain.duplicate, true);

  // 4. Payment method + billing contact updates.
  const pm = await processStripeEvent(
    db,
    event('payment_method.attached', {
      id: 'pm_flow_1',
      customer: 'cus_flow_1',
      card: { brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2030 },
    }),
  );
  assert.deepEqual(pm.ledgerTypes, ['payment_method.attached']);
  state = await getTenantBillingState(db, tenantId);
  assert.equal(state.paymentMethod?.last4, '4242');
  await processStripeEvent(db, event('customer.updated', { id: 'cus_flow_1', email: 'finance@acme.test' }));
  state = await getTenantBillingState(db, tenantId);
  assert.equal(state.billingEmail, 'finance@acme.test');

  // 5. Invoice finalized + paid are recorded and recover past_due.
  await processStripeEvent(
    db,
    event('invoice.finalized', {
      id: 'in_flow_1',
      customer: 'cus_flow_1',
      subscription: 'sub_flow_1',
      number: 'TG-1001',
      status: 'open',
      amount_due: 49900,
      amount_paid: 0,
      currency: 'usd',
      created: Math.floor(Date.now() / 1000),
      parent: { subscription_details: { subscription: 'sub_flow_1' } },
    }),
  );
  const paid = await processStripeEvent(
    db,
    event('invoice.paid', {
      id: 'in_flow_1',
      customer: 'cus_flow_1',
      subscription: 'sub_flow_1',
      number: 'TG-1001',
      status: 'paid',
      amount_due: 49900,
      amount_paid: 49900,
      currency: 'usd',
      created: Math.floor(Date.now() / 1000),
      status_transitions: { paid_at: Math.floor(Date.now() / 1000) },
      hosted_invoice_url: 'https://invoice.stripe.test/in_flow_1',
      parent: { subscription_details: { subscription: 'sub_flow_1' } },
    }),
  );
  assert.ok(paid.ledgerTypes.includes('invoice.paid'));
  const invoices = await listTenantInvoices(db, tenantId);
  assert.equal(invoices.length, 1);
  assert.equal(invoices[0].invoiceId, 'in_flow_1');
  assert.equal(invoices[0].status, 'paid');
  assert.equal(invoices[0].amountPaid, 49900);

  // 6. Payment failure sets past_due + grace and sends notification; recovery clears it.
  const failed = await processStripeEvent(
    db,
    event('invoice.payment_failed', {
      id: 'in_flow_2',
      customer: 'cus_flow_1',
      subscription: 'sub_flow_1',
      number: 'TG-1002',
      status: 'open',
      amount_due: 49900,
      amount_paid: 0,
      attempt_count: 1,
      currency: 'usd',
      created: Math.floor(Date.now() / 1000),
      parent: { subscription_details: { subscription: 'sub_flow_1' } },
    }),
  );
  assert.ok(failed.ledgerTypes.includes('invoice.payment_failed'));
  state = await getTenantBillingState(db, tenantId);
  assert.equal(state.status, 'past_due');
  assert.equal(state.lastPaymentStatus, 'failed');
  assert.ok(state.graceUntil);
  await processStripeEvent(
    db,
    event('invoice.payment_succeeded', {
      id: 'in_flow_2',
      customer: 'cus_flow_1',
      subscription: 'sub_flow_1',
      number: 'TG-1002',
      status: 'paid',
      amount_due: 49900,
      amount_paid: 49900,
      currency: 'usd',
      created: Math.floor(Date.now() / 1000),
      parent: { subscription_details: { subscription: 'sub_flow_1' } },
    }),
  );
  state = await getTenantBillingState(db, tenantId);
  assert.equal(state.status, 'active');
  assert.equal(state.graceUntil, null);

  // 7. Cancel scheduled -> resumed.
  const scheduled = await processStripeEvent(
    db,
    event('customer.subscription.updated', {
      id: 'sub_flow_1',
      customer: 'cus_flow_1',
      status: 'active',
      current_period_end: futureUnix,
      cancel_at_period_end: true,
      metadata: { tenantId, plan: 'professional', interval: 'month' },
    }),
  );
  assert.ok(scheduled.ledgerTypes.includes('subscription.cancel_scheduled'));
  assert.equal((await getTenantBillingState(db, tenantId)).cancelAtPeriodEnd, true);
  const resumed = await processStripeEvent(
    db,
    event('customer.subscription.updated', {
      id: 'sub_flow_1',
      customer: 'cus_flow_1',
      status: 'active',
      current_period_end: futureUnix,
      cancel_at_period_end: false,
      metadata: { tenantId, plan: 'professional', interval: 'month' },
    }),
  );
  assert.ok(resumed.ledgerTypes.includes('subscription.resumed'));
  assert.equal((await getTenantBillingState(db, tenantId)).cancelAtPeriodEnd, false);

  // 8. Trial warning, pause, resume-from-pause, dispute, refund, unknown.
  const trialEnd = await processStripeEvent(
    db,
    event('customer.subscription.trial_will_end', {
      id: 'sub_flow_1',
      customer: 'cus_flow_1',
      status: 'trialing',
      trial_end: futureUnix,
      metadata: { tenantId, plan: 'professional', interval: 'month' },
    }),
  );
  assert.ok(trialEnd.ledgerTypes.includes('subscription.trial_will_end'));
  const paused = await processStripeEvent(
    db,
    event('customer.subscription.paused', {
      id: 'sub_flow_1',
      customer: 'cus_flow_1',
      status: 'paused',
      current_period_end: futureUnix,
      metadata: { tenantId, plan: 'professional', interval: 'month' },
    }),
  );
  assert.ok(paused.ledgerTypes.includes('subscription.paused'));
  assert.equal((await getTenantBillingState(db, tenantId)).status, 'paused');
  const resumedPause = await processStripeEvent(
    db,
    event('customer.subscription.resumed', {
      id: 'sub_flow_1',
      customer: 'cus_flow_1',
      status: 'active',
      current_period_end: futureUnix,
      metadata: { tenantId, plan: 'professional', interval: 'month' },
    }),
  );
  assert.ok(resumedPause.ledgerTypes.includes('subscription.resumed_from_pause'));
  const charge = await processStripeEvent(
    db,
    event('charge.succeeded', { id: 'ch_flow_1', customer: 'cus_flow_1', amount: 49900 }),
  );
  assert.ok(charge.ledgerTypes.includes('charge.succeeded'));
  const dispute = await processStripeEvent(
    db,
    event('charge.dispute.created', { id: 'dp_flow_1', charge: 'ch_flow_1', amount: 49900, status: 'needs_response' }),
  );
  assert.ok(dispute.ledgerTypes.includes('dispute.created'));
  const refund = await processStripeEvent(
    db,
    event('refund.created', { id: 're_flow_1', charge: 'ch_flow_1', amount: 1000 }),
  );
  assert.ok(refund.ledgerTypes.includes('refund.created'));
  const unknown = await processStripeEvent(db, event('some.unknown.stripe.event', { id: 'x' }));
  assert.equal(unknown.outcome, 'ignored');

  // 9. Usage snapshots persist and read back.
  await saveUsageSnapshot(db, tenantId, { identities: 48, rules: 5, members: 2, tenants: 1, aiQueries: 3 });
  const usage = await getUsageSnapshot(db, tenantId);
  assert.equal(usage.identities, 48);
  assert.equal(usage.rules, 5);
  assert.equal(usage.aiQueries, 3);

  // 10. Deletion cancels + downgrades to Foundation, with plan.downgraded event.
  const deleted = await processStripeEvent(
    db,
    event('customer.subscription.deleted', {
      id: 'sub_flow_1',
      customer: 'cus_flow_1',
      status: 'canceled',
      canceled_at: pastUnix,
      current_period_end: pastUnix,
      metadata: { tenantId, plan: 'professional', interval: 'month' },
    }),
  );
  assert.ok(deleted.ledgerTypes.includes('subscription.canceled'));
  assert.ok(deleted.ledgerTypes.includes('subscription.deleted'));
  assert.ok(deleted.ledgerTypes.includes('plan.downgraded'));
  assert.equal(await tenantPlan(), 'foundation');
  state = await getTenantBillingState(db, tenantId);
  assert.equal(state.status, 'canceled');
  assert.equal(state.plan, 'foundation');

  // 11. All ledger events are persisted in reverse-chronological query.
  const ledger = await listTenantBillingEvents(db, tenantId);
  const types = new Set(ledger.map((entry) => entry.type));
  for (const expected of [
    'checkout.session.completed',
    'subscription.created',
    'subscription.activated',
    'payment_method.attached',
    'customer.updated',
    'invoice.finalized',
    'invoice.paid',
    'invoice.payment_failed',
    'invoice.payment_succeeded',
    'subscription.cancel_scheduled',
    'subscription.resumed',
    'subscription.trial_will_end',
    'subscription.paused',
    'subscription.resumed_from_pause',
    'charge.succeeded',
    'dispute.created',
    'refund.created',
    'subscription.canceled',
    'subscription.deleted',
    'plan.downgraded',
  ]) {
    assert.ok(types.has(expected as never), `missing ledger event ${expected}`);
  }
  assert.ok(ledger.length >= 20);

  // Unknown-tenant events are persisted as unresolved rather than crashing.
  const orphanEvent: StripeEventEnvelope = {
    id: 'evt_flow_orphan',
    type: 'invoice.paid',
    created: Math.floor(Date.now() / 1000),
    data: { object: { id: 'in_orphan', customer: 'cus_unknown', status: 'paid' } },
  };
  const unresolved = await processStripeEvent(db, orphanEvent);
  assert.equal(unresolved.outcome, 'tenant_not_found');
  assert.equal((await db.doc('stripeEvents/evt_flow_orphan').get()).data()?.status, 'unresolved');

  console.log('PASS: billing webhook and lifecycle flows');
}

run()
  .catch((err) => {
    console.error('FAIL: billing flow test', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await deleteApp(app);
  });
