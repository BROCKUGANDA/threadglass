import { PLAN_ENTITLEMENTS, type TenantPlan } from './plans';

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

export interface PaymentMethodSummary {
  brand: string;
  last4: string;
  expMonth: number;
  expYear: number;
}

export interface TenantBillingState {
  provider: 'stripe' | 'manual' | 'none';
  status: BillingStatus;
  plan: TenantPlan;
  interval: BillingInterval | null;
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  priceId: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  trialEndsAt: string | null;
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
  lookupKey: string;
  envKey: string;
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
  };
}

const PLAN_PRICES: Record<TenantPlan, Record<BillingInterval, number>> = {
  foundation: { month: 0, year: 0 },
  professional: { month: 49900, year: 499000 },
  enterprise: { month: 249900, year: 2499000 },
};

export const BILLING_PLAN_ORDER: TenantPlan[] = ['foundation', 'professional', 'enterprise'];

export const BILLING_CATALOG: Record<TenantPlan, BillingPlanDefinition> = {
  foundation: {
    plan: 'foundation',
    name: 'Foundation',
    badge: 'Visibility',
    description:
      'Identity universe inventory, 2D Thread Map, and transparent 8-factor path risk scoring.',
    paid: false,
    contactSales: false,
    trialDays: 0,
    prices: PLAN_PRICES.foundation,
    features: [
      'Up to 1,000 identities & resources',
      '25 PathSpec invariants',
      '5 workspace members',
      'JSON snapshot ingestion adapter',
      'CSV & executive risk reporting',
    ],
    limits: {
      identities: PLAN_ENTITLEMENTS.foundation.maxIdentities,
      rules: PLAN_ENTITLEMENTS.foundation.maxPathSpecRules,
      members: PLAN_ENTITLEMENTS.foundation.maxMembers,
      tenants: PLAN_ENTITLEMENTS.foundation.maxTenants,
      aiAnalyst: PLAN_ENTITLEMENTS.foundation.aiAnalyst,
    },
  },
  professional: {
    plan: 'professional',
    name: 'Professional',
    badge: 'Simulation & PathSpec',
    description:
      'Counterfactual Exposure Lab, PathSpec YAML tests, CI/CD JSON output, and AI Security Analyst.',
    paid: true,
    contactSales: false,
    trialDays: 14,
    prices: PLAN_PRICES.professional,
    features: [
      'Up to 5,000 identities & resources',
      '250 PathSpec invariants',
      '25 workspace members · 3 workspaces',
      'Counterfactual hop-by-hop playback',
      'AI Security Analyst with Gemini reasoning',
      'AI Agent & MCP bridge path analysis',
    ],
    limits: {
      identities: PLAN_ENTITLEMENTS.professional.maxIdentities,
      rules: PLAN_ENTITLEMENTS.professional.maxPathSpecRules,
      members: PLAN_ENTITLEMENTS.professional.maxMembers,
      tenants: PLAN_ENTITLEMENTS.professional.maxTenants,
      aiAnalyst: PLAN_ENTITLEMENTS.professional.aiAnalyst,
    },
  },
  enterprise: {
    plan: 'enterprise',
    name: 'Enterprise',
    badge: 'Governance & Assurance',
    description:
      'Multi-workspace isolation, RBAC separation of duties, retention controls, and hash-chained evidence vault.',
    paid: true,
    contactSales: false,
    trialDays: 14,
    prices: PLAN_PRICES.enterprise,
    features: [
      'Up to 50,000 identities & resources',
      '1,000 PathSpec invariants',
      '250 workspace members · 25 workspaces',
      'Multi-workspace isolation & retention controls',
      'CISO/Owner separation-of-duties approval',
      'Tamper-evident evidence & audit exports',
      'Priority commercial support & onboarding',
    ],
    limits: {
      identities: PLAN_ENTITLEMENTS.enterprise.maxIdentities,
      rules: PLAN_ENTITLEMENTS.enterprise.maxPathSpecRules,
      members: PLAN_ENTITLEMENTS.enterprise.maxMembers,
      tenants: PLAN_ENTITLEMENTS.enterprise.maxTenants,
      aiAnalyst: PLAN_ENTITLEMENTS.enterprise.aiAnalyst,
    },
  },
};

export const DEFAULT_TENANT_BILLING_STATE: TenantBillingState = {
  provider: 'none',
  status: 'none',
  plan: 'foundation',
  interval: null,
  stripeCustomerId: null,
  stripeSubscriptionId: null,
  priceId: null,
  currentPeriodStart: null,
  currentPeriodEnd: null,
  cancelAtPeriodEnd: false,
  canceledAt: null,
  trialEndsAt: null,
  billingEmail: null,
  paymentMethod: null,
  lastInvoiceId: null,
  lastPaymentStatus: null,
  graceUntil: null,
  updatedAt: null,
};

export const BILLING_EVENT_TYPES = [
  'checkout.session.created',
  'checkout.session.completed',
  'checkout.session.expired',
  'portal.session.created',
  'subscription.created',
  'subscription.updated',
  'subscription.activated',
  'subscription.change_requested',
  'subscription.cancel_scheduled',
  'subscription.resumed',
  'subscription.canceled',
  'subscription.paused',
  'subscription.resumed_from_pause',
  'subscription.trial_will_end',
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
  'payment_method.attached',
  'payment_method.updated',
  'payment_method.detached',
  'customer.updated',
  'customer.deleted',
  'plan.changed',
  'plan.downgraded',
  'plan.comp_override',
  'usage.reported',
  'usage.limit_warning',
  'usage.limit_exceeded',
  'charge.succeeded',
  'refund.created',
  'charge.refunded',
  'dispute.created',
  'dispute.closed',
  'billing.sync',
] as const;

export type BillingEventType = (typeof BILLING_EVENT_TYPES)[number];

export interface BillingEventRecord {
  id: string;
  tenantId: string;
  type: BillingEventType;
  source: 'stripe' | 'app' | 'admin' | 'system';
  actorUid: string | null;
  providerEventId: string | null;
  summary: string;
  data: Record<string, unknown>;
  createdAt: string;
}

export interface BillingQuote {
  plan: TenantPlan;
  interval: BillingInterval;
  currency: 'usd';
  baseCents: number;
  discountCents: number;
  totalCents: number;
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

export function normalizeBillingInterval(value: unknown): BillingInterval | null {
  if (value === 'monthly') return 'month';
  if (value === 'yearly' || value === 'annual') return 'year';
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
    lookupKey: `threadglass_${plan}_${interval}`,
    envKey: `STRIPE_PRICE_${plan.toUpperCase()}_${interval.toUpperCase()}`,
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

export function computeQuote(
  plan: TenantPlan,
  interval: BillingInterval,
  discountPercent = 0,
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
  return {
    plan,
    interval,
    currency: 'usd',
    baseCents,
    discountCents,
    totalCents,
    monthlyEquivalentCents: interval === 'year' ? Math.round(totalCents / 12) : totalCents,
    annualSavingsPercent,
    discountPercent: pct,
  };
}

export function mapStripeSubscriptionStatus(status: unknown): BillingStatus {
  switch (String(status || '').toLowerCase()) {
    case 'active':
      return 'active';
    case 'trialing':
      return 'trialing';
    case 'past_due':
      return 'past_due';
    case 'canceled':
      return 'canceled';
    case 'unpaid':
      return 'unpaid';
    case 'incomplete':
      return 'incomplete';
    case 'incomplete_expired':
      return 'incomplete_expired';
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
  if (status === 'active' || status === 'trialing' || status === 'past_due') return true;
  if (status === 'canceled' && currentPeriodEnd) {
    const endMs = Date.parse(currentPeriodEnd);
    return Number.isFinite(endMs) && endMs > nowMs;
  }
  return false;
}

/**
 * A tenant with no Stripe billing record (legacy or admin-provisioned) keeps
 * its stored plan. Once Stripe owns the subscription, non-entitled statuses
 * fall back to Foundation.
 */
export function getEffectivePlan(
  plan: TenantPlan,
  billing: Pick<TenantBillingState, 'provider' | 'status' | 'currentPeriodEnd'> | null | undefined,
  nowMs = Date.now(),
): TenantPlan {
  if (!billing || billing.provider !== 'stripe' || billing.status === 'none') return plan;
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

function unixToIso(value: unknown): string | null {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num) || num <= 0) return null;
  return new Date(num * 1000).toISOString();
}

function stringId(value: unknown): string | null {
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (value && typeof value === 'object') {
    const id = (value as { id?: unknown }).id;
    if (typeof id === 'string' && id.trim()) return id.trim();
  }
  return null;
}

function readPlan(value: unknown): TenantPlan | null {
  return value === 'foundation' || value === 'professional' || value === 'enterprise'
    ? value
    : null;
}

export interface NormalizedSubscription {
  stripeCustomerId: string | null;
  stripeSubscriptionId: string | null;
  status: BillingStatus;
  plan: TenantPlan | null;
  interval: BillingInterval | null;
  priceId: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  cancelAtPeriodEnd: boolean;
  canceledAt: string | null;
  trialEndsAt: string | null;
  metadata: Record<string, string>;
}

export function normalizeStripeSubscription(raw: Record<string, unknown>): NormalizedSubscription {
  const metadataRaw = raw.metadata && typeof raw.metadata === 'object'
    ? (raw.metadata as Record<string, unknown>)
    : {};
  const metadata: Record<string, string> = {};
  for (const [key, value] of Object.entries(metadataRaw)) {
    if (typeof value === 'string') metadata[key] = value;
  }
  const items = (raw.items as { data?: Array<Record<string, unknown>> } | undefined)?.data ?? [];
  const firstItem = items[0] ?? {};
  const price = (firstItem.price ?? {}) as Record<string, unknown>;
  const recurring = (price.recurring ?? {}) as Record<string, unknown>;
  const plan =
    readPlan(metadata.plan) ??
    readPlan(price.metadata && (price.metadata as Record<string, unknown>).threadglass_plan);
  const interval =
    normalizeBillingInterval(metadata.interval) ??
    normalizeBillingInterval(recurring.interval);
  const status = mapStripeSubscriptionStatus(raw.status);
  return {
    stripeCustomerId: stringId(raw.customer),
    stripeSubscriptionId: typeof raw.id === 'string' ? raw.id : null,
    status,
    plan,
    interval,
    priceId: typeof price.id === 'string' ? price.id : null,
    currentPeriodStart: unixToIso(raw.current_period_start ?? firstItem.current_period_start),
    currentPeriodEnd: unixToIso(raw.current_period_end ?? firstItem.current_period_end),
    cancelAtPeriodEnd: Boolean(raw.cancel_at_period_end),
    canceledAt: unixToIso(raw.canceled_at),
    trialEndsAt: unixToIso(raw.trial_end),
    metadata,
  };
}

export interface NormalizedInvoice {
  invoiceId: string;
  customerId: string | null;
  subscriptionId: string | null;
  number: string | null;
  status: 'draft' | 'open' | 'paid' | 'void' | 'uncollectible' | 'unknown';
  amountDue: number;
  amountPaid: number;
  amountRemaining: number;
  currency: string;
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
  customerEmail: string | null;
}

export function normalizeStripeInvoice(raw: Record<string, unknown>): NormalizedInvoice {
  const statusRaw = String(raw.status || 'unknown').toLowerCase();
  const status: NormalizedInvoice['status'] =
    statusRaw === 'draft' ||
    statusRaw === 'open' ||
    statusRaw === 'paid' ||
    statusRaw === 'void' ||
    statusRaw === 'uncollectible'
      ? statusRaw
      : 'unknown';
  const lines = (raw.lines as { data?: Array<Record<string, unknown>> } | undefined)?.data ?? [];
  const firstLine = lines[0] ?? {};
  const period = (firstLine.period ?? {}) as Record<string, unknown>;
  const subscriptionDetails = (raw.parent as { subscription_details?: Record<string, unknown> } | undefined)
    ?.subscription_details;
  const subscriptionId =
    stringId(raw.subscription) ??
    stringId(subscriptionDetails?.subscription) ??
    null;
  return {
    invoiceId: typeof raw.id === 'string' ? raw.id : '',
    customerId: stringId(raw.customer),
    subscriptionId,
    number: typeof raw.number === 'string' ? raw.number : null,
    status,
    amountDue: Number(raw.amount_due) || 0,
    amountPaid: Number(raw.amount_paid) || 0,
    amountRemaining: Number(raw.amount_remaining) || 0,
    currency: String(raw.currency || 'usd').toLowerCase(),
    createdAt: unixToIso(raw.created),
    dueDate: unixToIso(raw.due_date),
    paidAt: unixToIso(raw.status_transitions && (raw.status_transitions as Record<string, unknown>).paid_at),
    periodStart: unixToIso(raw.period_start ?? period.start),
    periodEnd: unixToIso(raw.period_end ?? period.end),
    hostedInvoiceUrl: typeof raw.hosted_invoice_url === 'string' ? raw.hosted_invoice_url : null,
    invoicePdf: typeof raw.invoice_pdf === 'string' ? raw.invoice_pdf : null,
    attemptCount: Number(raw.attempt_count) || 0,
    nextPaymentAttempt: unixToIso(raw.next_payment_attempt),
    billingReason: typeof raw.billing_reason === 'string' ? raw.billing_reason : null,
    description: typeof raw.description === 'string' ? raw.description : null,
    customerEmail: typeof raw.customer_email === 'string' ? raw.customer_email : null,
  };
}

export function normalizePaymentMethod(raw: Record<string, unknown>): PaymentMethodSummary | null {
  const card = (raw.card ?? {}) as Record<string, unknown>;
  const last4 = typeof card.last4 === 'string' ? card.last4 : null;
  if (!last4) return null;
  return {
    brand: typeof card.brand === 'string' ? card.brand : 'card',
    last4,
    expMonth: Number(card.exp_month) || 0,
    expYear: Number(card.exp_year) || 0,
  };
}

export function summarizeBillingEventData(
  type: BillingEventType,
  details: Record<string, unknown> = {},
): string {
  const amount =
    typeof details.amountCents === 'number' ? ` ${formatUsd(details.amountCents)}` : '';
  const plan = typeof details.plan === 'string' ? ` (${details.plan})` : '';
  switch (type) {
    case 'checkout.session.created':
      return `Checkout session created${plan}.`;
    case 'checkout.session.completed':
      return `Checkout completed${plan}${amount}.`;
    case 'subscription.created':
      return `Subscription created${plan}.`;
    case 'subscription.activated':
      return `Subscription activated${plan}.`;
    case 'subscription.updated':
      return `Subscription updated${plan}.`;
    case 'subscription.cancel_scheduled':
      return 'Subscription cancellation scheduled for period end.';
    case 'subscription.resumed':
      return 'Subscription renewal resumed.';
    case 'subscription.canceled':
      return 'Subscription canceled; workspace reverted to Foundation.';
    case 'subscription.paused':
      return 'Subscription paused.';
    case 'subscription.resumed_from_pause':
      return 'Subscription resumed from pause.';
    case 'subscription.trial_will_end':
      return 'Subscription trial ends within 3 days.';
    case 'invoice.paid':
    case 'invoice.payment_succeeded':
      return `Invoice paid${amount}.`;
    case 'invoice.payment_failed':
      return `Invoice payment failed${amount}.`;
    case 'invoice.finalized':
      return `Invoice finalized${amount}.`;
    case 'invoice.voided':
      return 'Invoice voided.';
    case 'invoice.upcoming':
      return `Upcoming invoice${amount}.`;
    case 'plan.changed':
      return `Plan changed${plan}.`;
    case 'plan.comp_override':
      return `Plan overridden by platform admin${plan}.`;
    case 'refund.created':
    case 'charge.refunded':
      return `Refund processed${amount}.`;
    case 'charge.succeeded':
      return `Charge succeeded${amount}.`;
    case 'dispute.created':
      return 'Payment dispute opened.';
    case 'dispute.closed':
      return 'Payment dispute closed.';
    default:
      return `Billing event: ${type.replace(/\./g, ' ')}.`;
  }
}
