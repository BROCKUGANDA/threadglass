import { PLAN_ENTITLEMENTS, PLAN_ORDER, type TenantPlan } from './plans';

export type BillingInterval = 'month' | 'year';

export type BillingStatus =
  | 'none'
  | 'trialing'
  | 'active'
  | 'past_due'
  | 'canceled'
  | 'unpaid'
  | 'incomplete'
  | 'incomplete_expired'
  | 'paused';

export type PaystackCurrency = 'USD' | 'NGN' | 'GHS' | 'KES' | 'ZAR';

export interface PaystackCurrencyDef {
  code: PaystackCurrency;
  symbol: string;
  label: string;
  rateFromUsd: number;
  minorFactor: number;
}

export const PAYSTACK_CURRENCIES: Record<PaystackCurrency, PaystackCurrencyDef> = {
  USD: { code: 'USD', symbol: '$', label: 'US Dollar (USD)', rateFromUsd: 1, minorFactor: 100 },
  NGN: { code: 'NGN', symbol: '₦', label: 'Nigerian Naira (NGN)', rateFromUsd: 1580, minorFactor: 100 },
  GHS: { code: 'GHS', symbol: 'GH₵', label: 'Ghanaian Cedi (GHS)', rateFromUsd: 15.2, minorFactor: 100 },
  KES: { code: 'KES', symbol: 'KSh', label: 'Kenyan Shilling (KES)', rateFromUsd: 129, minorFactor: 100 },
  ZAR: { code: 'ZAR', symbol: 'R', label: 'South African Rand (ZAR)', rateFromUsd: 18.4, minorFactor: 100 },
};

export interface PaymentMethodSummary {
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
  bank?: string | null;
  channel?: string | null;
}

export interface TenantBillingState {
  provider: 'paystack' | 'trial' | 'manual' | 'none';
  status: BillingStatus;
  plan: TenantPlan;
  interval: BillingInterval | null;
  paystackCustomerCode: string | null;
  paystackCustomerEmail: string | null;
  paystackSubscriptionCode: string | null;
  paystackPlanCode: string | null;
  paystackReference: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  trialEndsAt: string | null;
  trialUsed: boolean;
  billingEmail: string | null;
  paymentMethod: PaymentMethodSummary | null;
  lastInvoiceId: string | null;
  lastPaymentStatus: string | null;
  graceUntil: string | null;
  updatedAt: string | null;
}

export interface BillingPlanPrice {
  plan: TenantPlan;
  interval: BillingInterval;
  amountCents: number;
  currency: 'usd';
}

export interface BillingPlanDefinition {
  plan: TenantPlan;
  name: string;
  badge: string;
  description: string;
  paid: boolean;
  contactSales: boolean;
  trialDays: number;
  prices: Record<BillingInterval, number>;
  features: string[];
  limits: {
    identities: number;
    rules: number;
    members: number;
    tenants: number;
    aiAnalyst: boolean;
    counterfactualLab: boolean;
    remediationStudio: boolean;
    evidenceVault: boolean;
    retentionDays: number;
  };
}

export const BILLING_PLAN_ORDER: TenantPlan[] = [...PLAN_ORDER];

function planDefinition(plan: TenantPlan): BillingPlanDefinition {
  const entitlements = PLAN_ENTITLEMENTS[plan];
  return {
    plan,
    name: entitlements.label,
    badge: entitlements.badge,
    description: entitlements.description,
    paid: entitlements.priceMonthlyCents > 0,
    contactSales: entitlements.id === 'enterprise',
    trialDays: entitlements.trialDays,
    prices: {
      month: entitlements.priceMonthlyCents,
      year: entitlements.priceAnnualCents,
    },
    features: entitlements.features,
    limits: {
      identities: entitlements.maxIdentities,
      rules: entitlements.maxPathSpecRules,
      members: entitlements.maxMembers,
      tenants: entitlements.maxTenants,
      aiAnalyst: entitlements.aiAnalyst,
      counterfactualLab: entitlements.counterfactualLab,
      remediationStudio: entitlements.remediationStudio,
      evidenceVault: entitlements.evidenceVault,
      retentionDays: entitlements.maxRetentionDays,
    },
  };
}

export const BILLING_CATALOG: Record<TenantPlan, BillingPlanDefinition> = {
  foundation: planDefinition('foundation'),
  professional: planDefinition('professional'),
  enterprise: planDefinition('enterprise'),
};

export const DEFAULT_TENANT_BILLING_STATE: TenantBillingState = {
  provider: 'none',
  status: 'none',
  plan: 'foundation',
  interval: null,
  paystackCustomerCode: null,
  paystackCustomerEmail: null,
  paystackSubscriptionCode: null,
  paystackPlanCode: null,
  paystackReference: null,
  currentPeriodStart: null,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
  canceledAt: null,
  trialEndsAt: null,
  trialUsed: false,
  billingEmail: null,
  paymentMethod: null,
  lastInvoiceId: null,
  lastPaymentStatus: null,
  graceUntil: null,
  updatedAt: null,
};

export const BILLING_EVENT_TYPES = [
  'checkout.initialized',
  'checkout.completed',
  'checkout.verification_failed',
  'checkout.expired',
  'checkout.canceled',
  'subscription.created',
  'subscription.updated',
  'subscription.activated',
  'subscription.change_requested',
  'subscription.renewed',
  'subscription.cancel_scheduled',
  'subscription.resumed',
  'subscription.canceled',
  'subscription.disabled',
  'subscription.paused',
  'subscription.resumed_from_pause',
  'subscription.trial_started',
  'subscription.trial_will_end',
  'subscription.trial_expired',
  'subscription.deleted',
  'invoice.created',
  'invoice.finalized',
  'invoice.upcoming',
  'invoice.paid',
  'invoice.payment_succeeded',
  'invoice.payment_failed',
  'invoice.payment_action_required',
  'invoice.voided',
  'invoice.marked_uncollectible',
  'payment.succeeded',
  'payment.failed',
  'payment_method.saved',
  'payment_method.detached',
  'customer.updated',
  'plan.changed',
  'plan.downgraded',
  'plan.comp_override',
  'usage.reported',
  'usage.limit_warning',
  'usage.limit_exceeded',
  'refund.created',
  'dispute.created',
  'dispute.closed',
  'billing.sync',
] as const;

export type BillingEventType = (typeof BILLING_EVENT_TYPES)[number];

export interface BillingEventRecord {
  id: string;
  tenantId: string;
  type: BillingEventType;
  source: 'paystack' | 'app' | 'admin' | 'system';
  actorUid: string | null;
  providerEventId: string | null;
  summary: string;
  data: Record<string, unknown>;
  createdAt: string;
}

export interface BillingQuote {
  plan: TenantPlan;
  interval: BillingInterval;
  currency: PaystackCurrency;
  fxRate: number;
  baseCents: number;
  discountCents: number;
  totalCents: number;
  totalMinor: number;
  monthlyEquivalentCents: number;
  annualSavingsPercent: number;
  discountPercent: number;
}

export interface PlanUsageSnapshot {
  identities: number;
  rules: number;
  members: number;
  tenants: number;
  aiQueries?: number;
}

export interface PlanUsageCheck {
  key: 'identities' | 'rules' | 'members' | 'tenants';
  label: string;
  used: number;
  limit: number;
  percent: number;
  state: 'ok' | 'warning' | 'exceeded';
}

export interface PlanUsageEvaluation {
  plan: TenantPlan;
  checks: PlanUsageCheck[];
  overallState: 'ok' | 'warning' | 'exceeded';
  aiAnalystAvailable: boolean;
}

export function isBillingInterval(value: unknown): value is BillingInterval {
  return value === 'month' || value === 'year';
}

export function isPaystackCurrency(value: unknown): value is PaystackCurrency {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(PAYSTACK_CURRENCIES, value.toUpperCase());
}

export function normalizePaystackCurrency(value: unknown): PaystackCurrency {
  return isPaystackCurrency(value) ? (String(value).toUpperCase() as PaystackCurrency) : 'USD';
}

export function normalizeBillingInterval(value: unknown): BillingInterval | null {
  if (value === 'monthly') return 'month';
  if (value === 'yearly' || value === 'annual' || value === 'annually') return 'year';
  return isBillingInterval(value) ? value : null;
}

export function isBillingStatus(value: unknown): value is BillingStatus {
  return (
    value === 'none' ||
    value === 'trialing' ||
    value === 'active' ||
    value === 'past_due' ||
    value === 'canceled' ||
    value === 'unpaid' ||
    value === 'incomplete' ||
    value === 'incomplete_expired' ||
    value === 'paused'
  );
}

export function getPlanPrice(
  plan: TenantPlan,
  interval: BillingInterval,
): BillingPlanPrice | null {
  const definition = BILLING_CATALOG[plan];
  if (!definition.paid) return null;
  return {
    plan,
    interval,
    amountCents: definition.prices[interval],
    currency: 'usd',
  };
}

export function formatUsd(cents: number): string {
  const safe = Number.isFinite(cents) ? cents : 0;
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    maximumFractionDigits: safe % 100 === 0 ? 0 : 2,
  }).format(safe / 100);
}

export function formatCurrencyMinor(amountMinor: number, currency: string = 'USD'): string {
  const code = normalizePaystackCurrency(currency);
  const def = PAYSTACK_CURRENCIES[code];
  const safe = Number.isFinite(amountMinor) ? amountMinor : 0;
  try {
    return new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: code,
      maximumFractionDigits: def.minorFactor === 100 ? 2 : 0,
    }).format(safe / def.minorFactor);
  } catch {
    return `${def.symbol}${(safe / def.minorFactor).toFixed(2)}`;
  }
}

export function computeQuote(
  plan: TenantPlan,
  interval: BillingInterval,
  discountPercent = 0,
  currency: PaystackCurrency = 'USD',
): BillingQuote {
  const definition = BILLING_CATALOG[plan];
  const baseCents = definition.prices[interval];
  const pct = Math.min(100, Math.max(0, Math.round(Number.isFinite(discountPercent) ? discountPercent : 0)));
  const discountCents = Math.round((baseCents * pct) / 100);
  const totalCents = Math.max(0, baseCents - discountCents);
  const monthlyTwelve = definition.prices.month * 12;
  const annualSavingsPercent =
    interval === 'year' && monthlyTwelve > 0
      ? Math.max(0, Math.round(((monthlyTwelve - baseCents) / monthlyTwelve) * 100))
      : 0;
  const cur = PAYSTACK_CURRENCIES[currency] ?? PAYSTACK_CURRENCIES.USD;
  // Minor units = USD major-equivalent (totalCents / 100) x rate x minorFactor,
  // so any minorFactor != 100 currency converts correctly.
  const totalMinor = Math.max(0, Math.round((totalCents / 100) * cur.rateFromUsd * cur.minorFactor));
  return {
    plan,
    interval,
    currency: cur.code,
    fxRate: cur.rateFromUsd,
    baseCents,
    discountCents,
    totalCents,
    totalMinor,
    monthlyEquivalentCents: interval === 'year' ? Math.round(totalCents / 12) : totalCents,
    annualSavingsPercent,
    discountPercent: pct,
  };
}

/**
 * Paystack charges in minor units. This converts a USD-cent price to the
 * selected settlement currency, rounding to a whole minor unit.
 */
export function convertUsdCentsToMinor(
  usdCents: number,
  currency: PaystackCurrency,
): number {
  const cur = PAYSTACK_CURRENCIES[currency] ?? PAYSTACK_CURRENCIES.USD;
  return Math.max(0, Math.round((usdCents / 100) * cur.rateFromUsd * cur.minorFactor));
}

export function computeRetainedValueCreditUsdCents(params: {
  currentPlan: TenantPlan;
  currentInterval: BillingInterval;
  currentPeriodEnd: string | null;
  currentPeriodStart?: string | null;
  nowMs?: number;
}): number {
  if (!BILLING_CATALOG[params.currentPlan].paid || !params.currentPeriodEnd) return 0;
  const endMs = Date.parse(params.currentPeriodEnd);
  if (!Number.isFinite(endMs)) return 0;
  const now = params.nowMs ?? Date.now();
  const remainingMs = endMs - now;
  if (remainingMs <= 0) return 0;
  // Calendar-aware period: actual periodEnd - periodStart when both are finite
  // dates, else the fixed 30-day month / 365-day year fallback.
  let periodMs: number;
  const startMs =
    typeof params.currentPeriodStart === 'string' && params.currentPeriodStart.trim()
      ? Date.parse(params.currentPeriodStart)
      : NaN;
  if (Number.isFinite(startMs) && endMs > startMs) {
    periodMs = endMs - startMs;
  } else {
    periodMs = (params.currentInterval === 'year' ? 365 : 30) * 86_400_000;
  }
  const priceUsdCents = BILLING_CATALOG[params.currentPlan].prices[params.currentInterval];
  return Math.min(priceUsdCents, Math.round((priceUsdCents * remainingMs) / periodMs));
}

export function mapPaystackSubscriptionStatus(status: unknown): BillingStatus {
  switch (String(status || '').toLowerCase()) {
    case 'active':
    case 'trialing':
      return 'active';
    case 'non-renewing':
      return 'active';
    case 'past_due':
      return 'past_due';
    case 'disabled':
    case 'cancelled':
    case 'canceled':
      return 'canceled';
    case 'paused':
      return 'paused';
    default:
      return 'incomplete';
  }
}

export function isBillingStatusEntitled(
  status: BillingStatus,
  currentPeriodEnd: string | null,
  nowMs = Date.now(),
): boolean {
  const endMs = currentPeriodEnd ? Date.parse(currentPeriodEnd) : NaN;
  const hasValidEnd = Number.isFinite(endMs);
  if (status === 'trialing') return hasValidEnd && endMs > nowMs;
  if (status === 'active' || status === 'past_due') return hasValidEnd ? endMs > nowMs : true;
  if (status === 'canceled') return hasValidEnd && endMs > nowMs;
  return false;
}

/**
 * Manual/legacy tenants keep their stored plan. Paystack and trial tenants are
 * entitled only while billing status and period window allow it.
 */
export function getEffectivePlan(
  plan: TenantPlan,
  billing:
    | (Pick<TenantBillingState, 'provider' | 'status' | 'currentPeriodEnd'> & {
        graceUntil?: string | null;
      })
    | null
    | undefined,
  nowMs = Date.now(),
): TenantPlan {
  if (!billing || billing.provider === 'none' || billing.provider === 'manual') return plan;
  if (billing.status === 'none') return plan;
  if (billing.status === 'past_due' && billing.graceUntil) {
    const graceMs = Date.parse(billing.graceUntil);
    if (Number.isFinite(graceMs) && graceMs > nowMs) return plan;
  }
  if (isBillingStatusEntitled(billing.status, billing.currentPeriodEnd, nowMs)) return plan;
  return 'foundation';
}

export function evaluatePlanUsage(
  plan: TenantPlan,
  usage: PlanUsageSnapshot,
): PlanUsageEvaluation {
  const entitlements = PLAN_ENTITLEMENTS[plan];
  const definitions: Array<{
    key: PlanUsageCheck['key'];
    label: string;
    used: number;
    limit: number;
  }> = [
    { key: 'identities', label: 'Identities & resources', used: usage.identities, limit: entitlements.maxIdentities },
    { key: 'rules', label: 'PathSpec invariants', used: usage.rules, limit: entitlements.maxPathSpecRules },
    { key: 'members', label: 'Workspace members', used: usage.members, limit: entitlements.maxMembers },
    { key: 'tenants', label: 'Workspaces', used: usage.tenants, limit: entitlements.maxTenants },
  ];
  const checks: PlanUsageCheck[] = definitions.map((entry) => {
    const used = Math.max(0, Math.round(Number(entry.used) || 0));
    const limit = Math.max(1, entry.limit);
    const raw = (used / limit) * 100;
    const state: PlanUsageCheck['state'] =
      used > limit
        ? 'exceeded'
        : raw >= 80 && limit > 1
          ? 'warning'
          : 'ok';
    return {
      key: entry.key,
      label: entry.label,
      used,
      limit,
      percent: Math.min(100, Math.round(raw)),
      state,
    };
  });
  const overallState = checks.some((c) => c.state === 'exceeded')
    ? 'exceeded'
    : checks.some((c) => c.state === 'warning')
      ? 'warning'
      : 'ok';
  return {
    plan,
    checks,
    overallState,
    aiAnalystAvailable: entitlements.aiAnalyst,
  };
}

export function billingStatusTone(
  status: BillingStatus,
): 'neutral' | 'success' | 'warning' | 'danger' {
  if (status === 'active' || status === 'trialing') return 'success';
  if (status === 'past_due' || status === 'incomplete' || status === 'paused') return 'warning';
  if (status === 'unpaid' || status === 'incomplete_expired' || status === 'canceled') return 'danger';
  return 'neutral';
}

function isoFromDateLike(value: unknown): string | null {
  if (typeof value !== 'string' || !value.trim()) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? new Date(ms).toISOString() : null;
}

function readPlan(value: unknown): TenantPlan | null {
  return value === 'foundation' || value === 'professional' || value === 'enterprise'
    ? value
    : null;
}

export interface NormalizedPaystackTransaction {
  reference: string;
  status: 'success' | 'failed' | 'abandoned' | 'pending' | 'reversed' | 'unknown';
  amountMinor: number;
  currency: PaystackCurrency;
  channel: string;
  gatewayResponse: string;
  paidAt: string | null;
  customerCode: string | null;
  customerEmail: string | null;
  cardBrand: string | null;
  cardLast4: string | null;
  cardExpMonth: number;
  cardExpYear: number;
  cardBank: string | null;
  planCode: string | null;
  invoiceCode: string | null;
  metadata: Record<string, unknown>;
}

export function normalizePaystackTransaction(raw: Record<string, unknown>): NormalizedPaystackTransaction {
  const statusRaw = String(raw.status || '').toLowerCase();
  const status: NormalizedPaystackTransaction['status'] =
    statusRaw === 'success' ||
    statusRaw === 'failed' ||
    statusRaw === 'abandoned' ||
    statusRaw === 'pending' ||
    statusRaw === 'reversed'
      ? statusRaw
      : 'unknown';
  const auth = (raw.authorization && typeof raw.authorization === 'object'
    ? (raw.authorization as Record<string, unknown>)
    : {});
  const customer = (raw.customer && typeof raw.customer === 'object'
    ? (raw.customer as Record<string, unknown>)
    : {});
  const metadataRaw = raw.metadata;
  let metadata: Record<string, unknown> = {};
  if (metadataRaw && typeof metadataRaw === 'object' && !Array.isArray(metadataRaw)) {
    metadata = metadataRaw as Record<string, unknown>;
  } else if (typeof metadataRaw === 'string' && metadataRaw.trim()) {
    try {
      const parsed = JSON.parse(metadataRaw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) metadata = parsed;
    } catch {
      metadata = {};
    }
  }
  const plan = (raw.plan && typeof raw.plan === 'object' ? raw.plan : {}) as Record<string, unknown>;
  return {
    reference: String(raw.reference || ''),
    status,
    amountMinor: Number(raw.amount) || 0,
    currency: normalizePaystackCurrency(raw.currency),
    channel: String(raw.channel || 'card'),
    gatewayResponse: String(raw.gateway_response || ''),
    paidAt: isoFromDateLike(raw.paid_at),
    customerCode: typeof customer.customer_code === 'string' ? customer.customer_code : null,
    customerEmail: typeof customer.email === 'string' ? customer.email : null,
    cardBrand:
      typeof auth.card_type === 'string'
        ? auth.card_type
        : typeof auth.brand === 'string'
          ? auth.brand
          : null,
    cardLast4: typeof auth.last4 === 'string' ? auth.last4 : null,
    cardExpMonth: Number(auth.exp_month) || 0,
    cardExpYear: Number(auth.exp_year) || 0,
    cardBank: typeof auth.bank === 'string' ? auth.bank : null,
    planCode:
      typeof plan.plan_code === 'string'
        ? plan.plan_code
        : typeof raw.plan === 'string'
          ? raw.plan
          : null,
    invoiceCode:
      typeof raw.invoice_code === 'string'
        ? raw.invoice_code
        : raw.invoice && typeof raw.invoice === 'object'
          ? String((raw.invoice as Record<string, unknown>).invoice_code || '') || null
          : null,
    metadata,
  };
}

export interface NormalizedPaystackInvoice {
  invoiceId: string;
  number: string | null;
  subscriptionCode: string | null;
  customerCode: string | null;
  customerEmail: string | null;
  status: 'draft' | 'open' | 'paid' | 'void' | 'uncollectible' | 'failed' | 'unknown';
  amountDue: number;
  amountPaid: number;
  amountRemaining: number;
  currency: PaystackCurrency;
  createdAt: string | null;
  dueDate: string | null;
  paidAt: string | null;
  periodStart: string | null;
  periodEnd: string | null;
  hostedInvoiceUrl: string | null;
  invoicePdf: string | null;
  attemptCount: number;
  nextPaymentAttempt: string | null;
  billingReason: string | null;
  description: string | null;
  paymentReference: string | null;
  original: Record<string, unknown>;
}

/**
 * First non-empty string field from the Paystack invoice payload, else null.
 * Paystack invoice webhooks carry the hosted page / PDF under snake_case fields
 * (payment-request invoices expose `pdf_url`); keep null when absent.
 */
function invoiceLinkField(raw: Record<string, unknown>, fields: string[]): string | null {
  for (const field of fields) {
    const value = raw[field];
    if (typeof value === 'string' && value.trim()) return value;
  }
  return null;
}

export function normalizePaystackInvoice(raw: Record<string, unknown>): NormalizedPaystackInvoice {
  const statusRaw = String(raw.status || '').toLowerCase();
  const paidAt = isoFromDateLike(raw.paid_at);
  const isPaid = Boolean(paidAt) || statusRaw === 'paid' || statusRaw === 'success' || Number(raw.paid) === 1;
  const isFailed = statusRaw === 'failed' || statusRaw === 'payment_failed';
  const status: NormalizedPaystackInvoice['status'] =
    isPaid ? 'paid' : isFailed ? 'failed' : statusRaw === 'draft' ? 'draft' : statusRaw === 'void' ? 'void' : 'open';
  const customer = (raw.customer && typeof raw.customer === 'object'
    ? (raw.customer as Record<string, unknown>)
    : {});
  const amountDue = Number(raw.amount) || 0;
  const amountPaid = isPaid ? Number(raw.amount_paid ?? raw.amount) || amountDue : Number(raw.amount_paid) || 0;
  return {
    invoiceId: String(raw.invoice_code || raw.id || ''),
    number: typeof raw.invoice_code === 'string' ? raw.invoice_code : null,
    subscriptionCode: typeof raw.subscription === 'string'
      ? raw.subscription
      : raw.subscription && typeof raw.subscription === 'object'
        ? String((raw.subscription as Record<string, unknown>).subscription_code || '') || null
        : null,
    customerCode:
      typeof customer.customer_code === 'string'
        ? customer.customer_code
        : typeof raw.customer === 'string'
          ? raw.customer
          : null,
    customerEmail:
      typeof customer.email === 'string'
        ? customer.email
        : typeof raw.email === 'string'
          ? raw.email
          : null,
    status,
    amountDue,
    amountPaid,
    amountRemaining: Math.max(0, amountDue - amountPaid),
    currency: normalizePaystackCurrency(raw.currency),
    createdAt: isoFromDateLike(raw.created_at) ?? isoFromDateLike(raw.createdAt),
    dueDate: isoFromDateLike(raw.next_payment_date) ?? isoFromDateLike(raw.due_date),
    paidAt,
    periodStart: isoFromDateLike(raw.period_start) ?? isoFromDateLike(raw.created_at),
    periodEnd: isoFromDateLike(raw.next_payment_date),
    hostedInvoiceUrl: invoiceLinkField(raw, ['hosted_invoice_url', 'invoice_url', 'hosted_url']),
    invoicePdf: invoiceLinkField(raw, ['invoice_pdf_url', 'invoice_pdf', 'pdf_url']),
    attemptCount: Number(raw.attempt_count) || 0,
    nextPaymentAttempt: isoFromDateLike(raw.next_payment_date),
    billingReason: typeof raw.description === 'string' ? raw.description : null,
    description: typeof raw.description === 'string' ? raw.description : null,
    paymentReference: typeof raw.transaction === 'string'
      ? raw.transaction
      : raw.transaction && typeof raw.transaction === 'object'
        ? String((raw.transaction as Record<string, unknown>).reference || '') || null
        : typeof raw.reference === 'string'
          ? raw.reference
          : null,
    original: raw,
  };
}

export function normalizePaymentMethod(raw: Record<string, unknown>): PaymentMethodSummary | null {
  const auth = (raw.authorization && typeof raw.authorization === 'object'
    ? (raw.authorization as Record<string, unknown>)
    : raw);
  const last4 = typeof auth.last4 === 'string' ? auth.last4 : null;
  const bank = typeof auth.bank === 'string' ? auth.bank : null;
  const brand =
    typeof auth.card_type === 'string'
      ? auth.card_type
      : typeof auth.brand === 'string'
        ? auth.brand
        : typeof auth.channel === 'string'
          ? auth.channel
          : null;
  if (!last4 && !bank && !brand) return null;
  return {
    brand: brand || 'paystack',
    last4: last4 || '••••',
    expMonth: Number(auth.exp_month) || 0,
    expYear: Number(auth.exp_year) || 0,
    bank,
    channel: typeof auth.channel === 'string' ? auth.channel : null,
  };
}

/**
 * Trial-day copy follows the plan catalog trialDays: the payload plan field when
 * it names a known plan, otherwise the Professional default.
 */
function trialDaysFromDetails(details: Record<string, unknown>): number {
  const plan = readPlan(details.plan) ?? 'professional';
  return BILLING_CATALOG[plan].trialDays;
}

export function summarizeBillingEventData(
  type: BillingEventType,
  details: Record<string, unknown> = {},
): string {
  const amountMinor = typeof details.amountMinor === 'number' ? details.amountMinor : undefined;
  const currency = typeof details.currency === 'string' ? details.currency : 'USD';
  const amount = amountMinor !== undefined ? ` ${formatCurrencyMinor(amountMinor, currency)}` : '';
  const plan = typeof details.plan === 'string' ? ` (${details.plan})` : '';
  switch (type) {
    case 'checkout.initialized':
      return `Paystack checkout initialized${plan}${amount}.`;
    case 'checkout.completed':
      return `Paystack checkout completed${plan}${amount}.`;
    case 'checkout.verification_failed':
      return 'Paystack payment verification failed.';
    case 'checkout.expired':
    case 'checkout.canceled':
      return 'Paystack checkout was canceled or expired.';
    case 'subscription.created':
      return `Subscription created${plan}.`;
    case 'subscription.activated':
      return `Subscription activated${plan}.`;
    case 'subscription.updated':
      return `Subscription updated${plan}.`;
    case 'subscription.change_requested':
      return `Plan change submitted to Paystack${plan}.`;
    case 'subscription.renewed':
      return `Subscription renewed${plan}${amount}.`;
    case 'subscription.cancel_scheduled':
      return 'Subscription cancellation scheduled for period end.';
    case 'subscription.resumed':
      return 'Subscription renewal resumed.';
    case 'subscription.canceled':
      return 'Subscription canceled.';
    case 'subscription.disabled':
      return 'Paystack subscription disabled.';
    case 'subscription.paused':
      return 'Subscription paused.';
    case 'subscription.resumed_from_pause':
      return 'Subscription resumed from pause.';
    case 'subscription.trial_started': {
      const days = trialDaysFromDetails(details);
      return `${days}-day trial started${plan}.`;
    }
    case 'subscription.trial_will_end': {
      const days = trialDaysFromDetails(details);
      return `Subscription ${days}-day trial ends within 3 days.`;
    }
    case 'subscription.trial_expired':
      return 'Trial expired; workspace reverted to Foundation.';
    case 'subscription.deleted':
      return 'Subscription record deleted.';
    case 'invoice.paid':
    case 'invoice.payment_succeeded':
      return `Invoice paid${amount}.`;
    case 'invoice.payment_failed':
      return `Payment failed for invoice${amount}.`;
    case 'invoice.finalized':
      return `Invoice finalized${amount}.`;
    case 'invoice.created':
      return `Invoice created${amount}.`;
    case 'invoice.upcoming':
      return `Upcoming invoice${amount}.`;
    case 'invoice.voided':
      return 'Invoice voided.';
    case 'invoice.marked_uncollectible':
      return 'Invoice marked uncollectible.';
    case 'payment.succeeded':
      return `Paystack payment succeeded${amount}.`;
    case 'payment.failed':
      return `Paystack payment failed${amount}.`;
    case 'payment_method.saved':
      return 'Payment method saved from Paystack authorization.';
    case 'payment_method.detached':
      return 'Payment method detached.';
    case 'plan.changed':
      return `Plan changed${plan}.`;
    case 'plan.downgraded':
      return `Plan downgraded${plan}.`;
    case 'plan.comp_override':
      return `Plan provisioned by platform admin${plan}.`;
    case 'refund.created':
      return `Refund processed${amount}.`;
    case 'dispute.created':
      return 'Payment dispute opened.';
    case 'dispute.closed':
      return 'Payment dispute closed.';
    default:
      return `Billing event: ${type.replace(/\./g, ' ')}.`;
  }
}

// --- Add-on catalog ---------------------------------------------------------
export type BillingAddonKey = 'seats' | 'identities' | 'workspaces';

export interface BillingAddonDefinition {
  id: BillingAddonKey;
  label: string;
  unitLabel: string;
  /** Price in USD cents per quantity unit, per month. */
  unitUsdCents: number;
  /** How many entitlement units one purchased quantity grants. */
  unitsPerQuantity: number;
  maxQuantity: number;
  description: string;
}

export const BILLING_ADDONS: Record<BillingAddonKey, BillingAddonDefinition> = {
  seats: {
    id: 'seats',
    label: 'Additional member seats',
    unitLabel: 'seat / month',
    unitUsdCents: 700,
    unitsPerQuantity: 1,
    maxQuantity: 500,
    description: 'Adds one workspace member seat beyond your plan allowance.',
  },
  identities: {
    id: 'identities',
    label: 'Additional identity packs',
    unitLabel: '1,000 identities / month',
    unitUsdCents: 1900,
    unitsPerQuantity: 1000,
    maxQuantity: 200,
    description: 'Each pack raises the identity & resource limit by 1,000.',
  },
  workspaces: {
    id: 'workspaces',
    label: 'Additional workspaces',
    unitLabel: 'workspace / month',
    unitUsdCents: 1500,
    unitsPerQuantity: 1,
    maxQuantity: 100,
    description: 'Adds one cloud workspace beyond your plan allowance.',
  },
};

export const BILLING_ADDON_ORDER: BillingAddonKey[] = ['seats', 'identities', 'workspaces'];

export interface BillingAddonQuote {
  addon: BillingAddonKey;
  quantity: number;
  units: number;
  currency: PaystackCurrency;
  unitUsdCents: number;
  totalUsdCents: number;
  totalMinor: number;
}

export function getBillingAddonQuote(
  addon: BillingAddonKey,
  quantity: number,
  currency: PaystackCurrency = 'USD',
): BillingAddonQuote {
  const definition = BILLING_ADDONS[addon];
  const safeQuantity = Math.min(
    definition.maxQuantity,
    Math.max(1, Math.floor(Number.isFinite(quantity) ? quantity : 1)),
  );
  const totalUsdCents = definition.unitUsdCents * safeQuantity;
  return {
    addon,
    quantity: safeQuantity,
    units: safeQuantity * definition.unitsPerQuantity,
    currency,
    unitUsdCents: definition.unitUsdCents,
    totalUsdCents,
    totalMinor: convertUsdCentsToMinor(totalUsdCents, currency),
  };
}
