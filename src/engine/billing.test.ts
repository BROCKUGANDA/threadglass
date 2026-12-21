import test from 'node:test';
import assert from 'node:assert/strict';
import {
  BILLING_CATALOG,
  BILLING_PLAN_ORDER,
  billingStatusTone,
  computeQuote,
  evaluatePlanUsage,
  formatUsd,
  getEffectivePlan,
  getPlanPrice,
  isBillingStatusEntitled,
  mapStripeSubscriptionStatus,
  normalizeBillingInterval,
  normalizePaymentMethod,
  normalizeStripeInvoice,
  normalizeStripeSubscription,
  summarizeBillingEventData,
} from './billing';

test('billing catalog exposes paid prices and annual savings for all plans', () => {
  assert.deepEqual(BILLING_PLAN_ORDER, ['foundation', 'professional', 'enterprise']);
  assert.equal(BILLING_CATALOG.foundation.paid, false);
  assert.equal(getPlanPrice('foundation', 'month'), null);
  const proMonthly = getPlanPrice('professional', 'month');
  assert.equal(proMonthly?.amountCents, 49900);
  assert.equal(proMonthly?.envKey, 'STRIPE_PRICE_PROFESSIONAL_MONTH');
  const quote = computeQuote('professional', 'year');
  assert.equal(quote.totalCents, 499000);
  assert.equal(quote.annualSavingsPercent, 17);
  assert.equal(quote.monthlyEquivalentCents, 41583);
  assert.equal(formatUsd(49900), '$499');
  assert.equal(computeQuote('professional', 'month', 20).totalCents, 39920);
  assert.equal(computeQuote('foundation', 'year').totalCents, 0);
});

test('billing interval and stripe status normalization maps every state', () => {
  assert.equal(normalizeBillingInterval('monthly'), 'month');
  assert.equal(normalizeBillingInterval('yearly'), 'year');
  assert.equal(normalizeBillingInterval('week'), null);
  assert.equal(mapStripeSubscriptionStatus('active'), 'active');
  assert.equal(mapStripeSubscriptionStatus('past_due'), 'past_due');
  assert.equal(mapStripeSubscriptionStatus('incomplete_expired'), 'incomplete_expired');
  assert.equal(mapStripeSubscriptionStatus('weird'), 'incomplete');
  assert.equal(billingStatusTone('active'), 'success');
  assert.equal(billingStatusTone('past_due'), 'warning');
  assert.equal(billingStatusTone('unpaid'), 'danger');
  assert.equal(billingStatusTone('none'), 'neutral');
});

test('effective plan follows billing entitlements and grace window', () => {
  const future = new Date(Date.now() + 86400_000).toISOString();
  const past = new Date(Date.now() - 86400_000).toISOString();
  assert.equal(getEffectivePlan('professional', null), 'professional');
  assert.equal(
    getEffectivePlan('professional', { provider: 'manual', status: 'active', currentPeriodEnd: null }),
    'professional',
  );
  assert.equal(
    getEffectivePlan('professional', { provider: 'stripe', status: 'active', currentPeriodEnd: future }),
    'professional',
  );
  assert.equal(
    getEffectivePlan('enterprise', { provider: 'stripe', status: 'past_due', currentPeriodEnd: future }),
    'enterprise',
  );
  assert.equal(
    getEffectivePlan('professional', { provider: 'stripe', status: 'canceled', currentPeriodEnd: future }),
    'professional',
  );
  assert.equal(
    getEffectivePlan('professional', { provider: 'stripe', status: 'canceled', currentPeriodEnd: past }),
    'foundation',
  );
  assert.equal(
    getEffectivePlan('enterprise', { provider: 'stripe', status: 'unpaid', currentPeriodEnd: null }),
    'foundation',
  );
  assert.equal(isBillingStatusEntitled('canceled', future), true);
  assert.equal(isBillingStatusEntitled('canceled', past), false);
  assert.equal(isBillingStatusEntitled('incomplete', null), false);
});

test('plan usage evaluation flags warning and exceeded limits', () => {
  const ok = evaluatePlanUsage('foundation', { identities: 100, rules: 2, members: 1, tenants: 1 });
  assert.equal(ok.overallState, 'ok');
  assert.equal(ok.aiAnalystAvailable, false);
  const warn = evaluatePlanUsage('foundation', { identities: 900, rules: 25, members: 5, tenants: 1 });
  assert.equal(warn.overallState, 'warning');
  assert.ok(warn.checks.some((c) => c.key === 'identities' && c.percent === 90));
  const exceeded = evaluatePlanUsage('foundation', { identities: 1500, rules: 30, members: 6, tenants: 2 });
  assert.equal(exceeded.overallState, 'exceeded');
  assert.ok(exceeded.checks.every((c) => c.percent === 100));
  assert.equal(evaluatePlanUsage('professional', { identities: 0, rules: 0, members: 0, tenants: 0 }).aiAnalystAvailable, true);
});

test('stripe subscription normalization extracts plan, interval, period, and lifecycle', () => {
  const normalized = normalizeStripeSubscription({
    id: 'sub_123',
    customer: 'cus_123',
    status: 'trialing',
    current_period_start: 1700000000,
    current_period_end: 1702592000,
    cancel_at_period_end: true,
    trial_end: 1701000000,
    metadata: { tenantId: 't-acme', plan: 'professional', interval: 'year' },
    items: {
      data: [
        {
          price: {
            id: 'price_123',
            recurring: { interval: 'year' },
            metadata: { threadglass_plan: 'professional' },
          },
        },
      ],
    },
  });
  assert.equal(normalized.stripeSubscriptionId, 'sub_123');
  assert.equal(normalized.stripeCustomerId, 'cus_123');
  assert.equal(normalized.status, 'trialing');
  assert.equal(normalized.plan, 'professional');
  assert.equal(normalized.interval, 'year');
  assert.equal(normalized.priceId, 'price_123');
  assert.equal(normalized.cancelAtPeriodEnd, true);
  assert.ok(normalized.currentPeriodEnd?.startsWith('2023-12-'));
  assert.equal(normalized.metadata.tenantId, 't-acme');
});

test('stripe invoice normalization and payment method summary', () => {
  const invoice = normalizeStripeInvoice({
    id: 'in_123',
    customer: 'cus_123',
    number: 'TG-0001',
    status: 'paid',
    amount_due: 49900,
    amount_paid: 49900,
    amount_remaining: 0,
    currency: 'usd',
    created: 1700000000,
    due_date: 1700003600,
    status_transitions: { paid_at: 1700000100 },
    lines: { data: [{ period: { start: 1700000000, end: 1702592000 } }] },
    parent: { subscription_details: { subscription: 'sub_123' } },
    hosted_invoice_url: 'https://invoice.stripe.com/i/test',
    invoice_pdf: 'https://pay.stripe.com/invoice/test/pdf',
    attempt_count: 1,
    billing_reason: 'subscription_cycle',
    customer_email: 'billing@example.com',
  });
  assert.equal(invoice.invoiceId, 'in_123');
  assert.equal(invoice.subscriptionId, 'sub_123');
  assert.equal(invoice.status, 'paid');
  assert.equal(invoice.amountPaid, 49900);
  assert.equal(invoice.paidAt, new Date(1700000100 * 1000).toISOString());
  assert.equal(invoice.periodEnd, new Date(1702592000 * 1000).toISOString());
  assert.equal(
    normalizePaymentMethod({ card: { brand: 'visa', last4: '4242', exp_month: 12, exp_year: 2030 } })?.last4,
    '4242',
  );
  assert.equal(normalizePaymentMethod({}), null);
});

test('billing event summaries describe each commercial flow', () => {
  assert.match(summarizeBillingEventData('invoice.paid', { amountCents: 49900 }), /Invoice paid \$499/);
  assert.match(summarizeBillingEventData('invoice.payment_failed', { amountCents: 49900 }), /payment failed \$499/);
  assert.match(summarizeBillingEventData('plan.changed', { plan: 'enterprise' }), /plan.*enterprise/i);
  assert.match(summarizeBillingEventData('subscription.cancel_scheduled'), /period end/i);
  assert.match(summarizeBillingEventData('dispute.created'), /dispute/i);
});
