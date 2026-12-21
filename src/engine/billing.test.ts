import test from 'node:test';
import assert from 'node:assert/strict';
import { PLAN_ENTITLEMENTS } from './plans';
import {
  BILLING_CATALOG,
  BILLING_PLAN_ORDER,
  PAYSTACK_CURRENCIES,
  billingStatusTone,
  computeQuote,
  computeRetainedValueCreditUsdCents,
  convertUsdCentsToMinor,
  evaluatePlanUsage,
  formatCurrencyMinor,
  formatUsd,
  getEffectivePlan,
  getPlanPrice,
  isBillingStatusEntitled,
  mapPaystackSubscriptionStatus,
  normalizeBillingInterval,
  normalizePaystackInvoice,
  normalizePaystackTransaction,
  normalizePaymentMethod,
  summarizeBillingEventData,
} from './billing';

test('billing catalog exposes paid prices, currencies, and annual savings', () => {
  assert.deepEqual(BILLING_PLAN_ORDER, ['foundation', 'professional', 'enterprise']);
  assert.equal(BILLING_CATALOG.foundation.paid, false);
  for (const plan of BILLING_PLAN_ORDER) {
    const entitlements = PLAN_ENTITLEMENTS[plan];
    assert.equal(BILLING_CATALOG[plan].prices.month, entitlements.priceMonthlyCents);
    assert.equal(BILLING_CATALOG[plan].prices.year, entitlements.priceAnnualCents);
    assert.equal(BILLING_CATALOG[plan].limits.identities, entitlements.maxIdentities);
    assert.equal(BILLING_CATALOG[plan].limits.rules, entitlements.maxPathSpecRules);
    assert.equal(BILLING_CATALOG[plan].limits.members, entitlements.maxMembers);
    assert.equal(BILLING_CATALOG[plan].limits.tenants, entitlements.maxTenants);
    assert.equal(BILLING_CATALOG[plan].limits.counterfactualLab, entitlements.counterfactualLab);
    assert.equal(BILLING_CATALOG[plan].limits.remediationStudio, entitlements.remediationStudio);
    assert.equal(BILLING_CATALOG[plan].limits.evidenceVault, entitlements.evidenceVault);
    assert.equal(BILLING_CATALOG[plan].limits.retentionDays, entitlements.maxRetentionDays);
  }
  assert.equal(getPlanPrice('foundation', 'month'), null);
  const proMonthly = getPlanPrice('professional', 'month');
  assert.equal(proMonthly?.amountCents, 49900);
  const quote = computeQuote('professional', 'year');
  assert.equal(quote.totalCents, 499000);
  assert.equal(quote.totalMinor, 499000);
  assert.equal(quote.annualSavingsPercent, 17);
  assert.equal(quote.monthlyEquivalentCents, 41583);
  assert.equal(formatUsd(49900), '$499');
  assert.equal(computeQuote('professional', 'month', 20).totalCents, 39920);
  assert.equal(computeQuote('foundation', 'year').totalCents, 0);
  const ngn = computeQuote('professional', 'month', 0, 'NGN');
  assert.equal(ngn.currency, 'NGN');
  assert.equal(ngn.totalMinor, Math.round(49900 * PAYSTACK_CURRENCIES.NGN.rateFromUsd));
  assert.equal(convertUsdCentsToMinor(100, 'USD'), 100);
  assert.equal(formatCurrencyMinor(49900, 'USD'), '$499.00');
  assert.match(formatCurrencyMinor(ngn.totalMinor, 'NGN'), /₦|NGN/);
});

test('billing interval and Paystack status normalization maps lifecycle states', () => {
  assert.equal(normalizeBillingInterval('monthly'), 'month');
  assert.equal(normalizeBillingInterval('annually'), 'year');
  assert.equal(normalizeBillingInterval('yearly'), 'year');
  assert.equal(normalizeBillingInterval('week'), null);
  assert.equal(mapPaystackSubscriptionStatus('active'), 'active');
  assert.equal(mapPaystackSubscriptionStatus('non-renewing'), 'active');
  assert.equal(mapPaystackSubscriptionStatus('disabled'), 'canceled');
  assert.equal(mapPaystackSubscriptionStatus('paused'), 'paused');
  assert.equal(mapPaystackSubscriptionStatus('weird'), 'incomplete');
  assert.equal(billingStatusTone('active'), 'success');
  assert.equal(billingStatusTone('past_due'), 'warning');
  assert.equal(billingStatusTone('unpaid'), 'danger');
  assert.equal(billingStatusTone('none'), 'neutral');
});

test('effective plan follows Paystack/trial entitlements and grace window', () => {
  const future = new Date(Date.now() + 86400_000).toISOString();
  const past = new Date(Date.now() - 86400_000).toISOString();
  assert.equal(getEffectivePlan('professional', null), 'professional');
  assert.equal(
    getEffectivePlan('professional', { provider: 'manual', status: 'active', currentPeriodEnd: null }),
    'professional',
  );
  assert.equal(
    getEffectivePlan('professional', { provider: 'paystack', status: 'active', currentPeriodEnd: future }),
    'professional',
  );
  assert.equal(
    getEffectivePlan('enterprise', { provider: 'paystack', status: 'past_due', currentPeriodEnd: future }),
    'enterprise',
  );
  assert.equal(
    getEffectivePlan('professional', { provider: 'trial', status: 'trialing', currentPeriodEnd: future }),
    'professional',
  );
  assert.equal(
    getEffectivePlan('professional', { provider: 'trial', status: 'trialing', currentPeriodEnd: past }),
    'foundation',
  );
  assert.equal(
    getEffectivePlan('professional', { provider: 'paystack', status: 'canceled', currentPeriodEnd: future }),
    'professional',
  );
  assert.equal(
    getEffectivePlan('professional', { provider: 'paystack', status: 'canceled', currentPeriodEnd: past }),
    'foundation',
  );
  assert.equal(isBillingStatusEntitled('canceled', future), true);
  assert.equal(isBillingStatusEntitled('canceled', past), false);
  assert.equal(isBillingStatusEntitled('incomplete', null), false);
  assert.equal(
    computeRetainedValueCreditUsdCents({
      currentPlan: 'professional',
      currentInterval: 'month',
      currentPeriodEnd: new Date(Date.now() + 15 * 86_400_000).toISOString(),
    }) > 20000,
    true,
  );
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

test('Paystack transaction normalization extracts payment method and metadata', () => {
  const tx = normalizePaystackTransaction({
    reference: 'TG-ACME-001',
    status: 'success',
    amount: 49900,
    currency: 'USD',
    channel: 'card',
    gateway_response: 'Approved',
    paid_at: '2026-12-21T10:00:00.000Z',
    customer: { customer_code: 'CUS_123', email: 'billing@acme.test' },
    authorization: { card_type: 'visa', last4: '4242', exp_month: '12', exp_year: '2030', bank: 'Test Bank' },
    plan: { plan_code: 'PLN_123' },
    metadata: { tenantId: 't-acme', plan: 'professional', interval: 'month' },
  });
  assert.equal(tx.reference, 'TG-ACME-001');
  assert.equal(tx.status, 'success');
  assert.equal(tx.amountMinor, 49900);
  assert.equal(tx.currency, 'USD');
  assert.equal(tx.customerCode, 'CUS_123');
  assert.equal(tx.customerEmail, 'billing@acme.test');
  assert.equal(tx.cardBrand, 'visa');
  assert.equal(tx.cardLast4, '4242');
  assert.equal(tx.planCode, 'PLN_123');
  assert.equal(tx.metadata.tenantId, 't-acme');
  assert.equal(normalizePaystackTransaction({ status: 'mystery' }).status, 'unknown');
  assert.equal(normalizePaymentMethod({ authorization: { card_type: 'verve', last4: '0001', bank: 'GTB' } })?.last4, '0001');
  assert.equal(normalizePaymentMethod({}), null);
});

test('Paystack invoice normalization maps paid, failed, and open invoices', () => {
  const paid = normalizePaystackInvoice({
    invoice_code: 'INV_123',
    subscription: 'SUB_123',
    customer: { customer_code: 'CUS_123', email: 'billing@acme.test' },
    status: 'paid',
    amount: 49900,
    paid_at: '2026-12-21T10:00:00.000Z',
    next_payment_date: '2027-01-20T10:00:00.000Z',
    currency: 'usd',
    transaction: { reference: 'TG-ACME-001' },
    description: 'Professional monthly',
  });
  assert.equal(paid.invoiceId, 'INV_123');
  assert.equal(paid.subscriptionCode, 'SUB_123');
  assert.equal(paid.status, 'paid');
  assert.equal(paid.amountPaid, 49900);
  assert.equal(paid.currency, 'USD');
  assert.equal(paid.paymentReference, 'TG-ACME-001');
  assert.equal(paid.periodEnd, '2027-01-20T10:00:00.000Z');
  const failed = normalizePaystackInvoice({ invoice_code: 'INV_124', status: 'failed', amount: 1000, currency: 'NGN' });
  assert.equal(failed.status, 'failed');
  assert.equal(failed.amountPaid, 0);
  assert.equal(failed.currency, 'NGN');
});

test('billing event summaries describe Paystack commercial flows', () => {
  assert.match(summarizeBillingEventData('payment.succeeded', { amountMinor: 49900, currency: 'USD' }), /Paystack payment succeeded \$499/);
  assert.match(summarizeBillingEventData('invoice.payment_failed', { amountMinor: 49900, currency: 'USD' }), /Payment failed.*\$499/);
  assert.match(summarizeBillingEventData('plan.changed', { plan: 'enterprise' }), /plan.*enterprise/i);
  assert.match(summarizeBillingEventData('subscription.cancel_scheduled'), /period end/i);
  assert.match(summarizeBillingEventData('dispute.created'), /dispute/i);
  assert.match(summarizeBillingEventData('subscription.trial_started', { plan: 'professional' }), /trial/i);
});
