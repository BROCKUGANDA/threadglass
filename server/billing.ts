import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { FieldValue, type Firestore } from 'firebase-admin/firestore';
import { emailNotifier } from './emailNotifier.ts';
import {
  BILLING_CATALOG,
  DEFAULT_TENANT_BILLING_STATE,
  type BillingEventRecord,
  type BillingEventType,
  type BillingInterval,
  type BillingStatus,
  type NormalizedPaystackInvoice,
  type NormalizedPaystackTransaction,
  type PaymentMethodSummary,
  type PaystackCurrency,
  type TenantBillingState,
  getPlanPrice,
  mapPaystackSubscriptionStatus,
  normalizeBillingInterval,
  normalizePaymentMethod,
  normalizePaystackCurrency,
  normalizePaystackInvoice,
  normalizePaystackTransaction,
  summarizeBillingEventData,
} from '../src/engine/billing.ts';
import type { TenantPlan } from '../src/engine/plans.ts';

const PAYSTACK_API_BASE = 'https://api.paystack.co';
const PAYSTACK_API_TIMEOUT_MS = 15_000;

export interface PaystackRuntimeConfig {
  secretKey: string | null;
  publicKey: string | null;
  webhookSecret: string | null;
  appUrl: string;
  mode: 'live' | 'test' | 'unconfigured';
}

export function readPaystackConfig(env: NodeJS.ProcessEnv = process.env): PaystackRuntimeConfig {
  const secretKey = env.PAYSTACK_SECRET_KEY?.trim() || null;
  const publicKey = env.PAYSTACK_PUBLIC_KEY?.trim() || null;
  const webhookSecret = env.PAYSTACK_WEBHOOK_SECRET?.trim() || secretKey;
  const appUrl = (env.APP_URL || 'https://threadglass.aiazimara.com').replace(/\/+$/, '');
  let mode: PaystackRuntimeConfig['mode'] = 'unconfigured';
  if (secretKey && secretKey.length >= 10) mode = secretKey.startsWith('sk_live_') ? 'live' : 'test';
  return { secretKey, publicKey, webhookSecret, appUrl, mode };
}

export function isPaystackConfigured(config: PaystackRuntimeConfig): boolean {
  return Boolean(config.secretKey && config.secretKey.length >= 10);
}

export class PaystackApiError extends Error {
  status: number;
  code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'PaystackApiError';
    this.status = status;
    this.code = code;
  }
}

export async function paystackRequest<T>(
  config: PaystackRuntimeConfig,
  method: 'GET' | 'POST',
  path: string,
  body?: Record<string, unknown>,
): Promise<T> {
  if (!isPaystackConfigured(config) || !config.secretKey) {
    throw new PaystackApiError(503, 'billing_not_configured', 'Paystack billing is not configured.');
  }
  let response: Response;
  try {
    response = await fetch(`${PAYSTACK_API_BASE}${path}`, {
      method,
      headers: {
        Authorization: `Bearer ${config.secretKey}`,
        'Content-Type': 'application/json',
      },
      body: method === 'POST' ? JSON.stringify(body ?? {}) : undefined,
      signal: AbortSignal.timeout(PAYSTACK_API_TIMEOUT_MS),
    });
  } catch (error) {
    throw new PaystackApiError(
      503,
      'paystack_unreachable',
      error instanceof Error ? `Paystack request failed: ${error.message}` : 'Paystack request failed.',
    );
  }
  const json = (await response.json().catch(() => ({}))) as {
    status?: boolean;
    message?: string;
    data?: unknown;
  };
  if (!response.ok || json.status === false) {
    throw new PaystackApiError(
      response.status >= 400 && response.status < 500 ? response.status : 502,
      `paystack_http_${response.status}`,
      json.message || `Paystack API responded ${response.status}.`,
    );
  }
  return json as T;
}

export interface PaystackInitResult {
  authorizationUrl: string;
  accessCode: string;
  reference: string;
}

export async function initializePaystackTransaction(
  config: PaystackRuntimeConfig,
  params: {
    email: string;
    amountMinor: number;
    currency: PaystackCurrency;
    reference: string;
    callbackUrl: string;
    channels?: string[];
    metadata: Record<string, unknown>;
  },
): Promise<PaystackInitResult> {
  const result = await paystackRequest<{
    data?: { authorization_url?: string; access_code?: string; reference?: string };
  }>(config, 'POST', '/transaction/initialize', {
    email: params.email,
    amount: Math.round(params.amountMinor),
    currency: params.currency,
    reference: params.reference,
    callback_url: params.callbackUrl,
    channels: params.channels ?? ['card', 'bank_transfer', 'ussd', 'mobile_money', 'bank'],
    metadata: params.metadata,
  });
  const data = result.data;
  if (!data?.authorization_url) {
    throw new PaystackApiError(502, 'paystack_initialize_invalid', 'Paystack did not return an authorization URL.');
  }
  return {
    authorizationUrl: data.authorization_url,
    accessCode: data.access_code || '',
    reference: data.reference || params.reference,
  };
}

export async function verifyPaystackTransaction(
  config: PaystackRuntimeConfig,
  reference: string,
): Promise<NormalizedPaystackTransaction> {
  const result = await paystackRequest<{ data?: Record<string, unknown> }>(
    config,
    'GET',
    `/transaction/verify/${encodeURIComponent(reference)}`,
  );
  if (!result.data) {
    throw new PaystackApiError(502, 'paystack_verify_invalid', 'Paystack did not return transaction details.');
  }
  return normalizePaystackTransaction(result.data);
}

export function verifyPaystackWebhookSignature(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  secret: string | undefined,
): boolean {
  if (!secret || !signatureHeader) return false;
  const raw = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody;
  const computed = createHmac('sha512', secret).update(raw).digest('hex');
  const provided = signatureHeader.trim().toLowerCase();
  const a = Buffer.from(provided, 'utf8');
  const b = Buffer.from(computed.toLowerCase(), 'utf8');
  return a.length === b.length && timingSafeEqual(a, b);
}

export interface PaystackEventEnvelope {
  id: string;
  event: string;
  data: Record<string, unknown>;
  rawHash: string;
}

export function parsePaystackWebhook(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  webhookSecret: string | null,
): PaystackEventEnvelope {
  if (!webhookSecret) {
    throw new PaystackApiError(503, 'billing_webhook_unconfigured', 'Paystack webhook secret is not configured.');
  }
  const raw = typeof rawBody === 'string' ? Buffer.from(rawBody, 'utf8') : rawBody;
  if (!verifyPaystackWebhookSignature(raw, signatureHeader, webhookSecret)) {
    throw new PaystackApiError(400, 'invalid_webhook_signature', 'Paystack webhook signature verification failed.');
  }
  const rawHash = createHash('sha256').update(raw).digest('hex');
  let parsed: { event?: unknown; data?: unknown };
  try {
    parsed = JSON.parse(raw.toString('utf8')) as { event?: unknown; data?: unknown };
  } catch {
    throw new PaystackApiError(400, 'invalid_webhook_payload', 'Paystack webhook payload is not valid JSON.');
  }
  if (typeof parsed.event !== 'string' || !parsed.data || typeof parsed.data !== 'object') {
    throw new PaystackApiError(400, 'invalid_webhook_event', 'Paystack webhook event shape is invalid.');
  }
  return {
    id: `pse_${rawHash.slice(0, 32)}`,
    event: parsed.event,
    data: parsed.data as Record<string, unknown>,
    rawHash,
  };
}

// --- Billing state and ledgers ----------------------------------------------

export async function getTenantBillingState(
  db: Firestore,
  tenantId: string,
): Promise<TenantBillingState> {
  const snap = await db.collection('tenants').doc(tenantId).collection('billing').doc('state').get();
  const raw = snap.exists ? (snap.data() as Record<string, unknown>) : {};
  const data = raw as Partial<TenantBillingState>;
  return {
    ...DEFAULT_TENANT_BILLING_STATE,
    ...data,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : null,
    paymentMethod: (data.paymentMethod as PaymentMethodSummary | null | undefined) ?? null,
  };
}

export async function readTenantBillingSnapshot(
  db: Firestore,
  tenantId: string,
): Promise<{ tenant: Record<string, unknown> | null; billing: TenantBillingState }> {
  const [tenantSnap, billing] = await Promise.all([
    db.collection('tenants').doc(tenantId).get(),
    getTenantBillingState(db, tenantId),
  ]);
  return {
    tenant: tenantSnap.exists ? (tenantSnap.data() as Record<string, unknown>) : null,
    billing,
  };
}

export async function updateTenantBillingState(
  db: Firestore,
  tenantId: string,
  patch: Partial<TenantBillingState>,
): Promise<TenantBillingState> {
  const ref = db.collection('tenants').doc(tenantId).collection('billing').doc('state');
  const existing = await getTenantBillingState(db, tenantId);
  const next: TenantBillingState = {
    ...existing,
    ...patch,
    updatedAt: new Date().toISOString(),
  };
  await ref.set(
    {
      ...next,
      updatedAtIso: next.updatedAt,
      updatedAtServer: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
  return next;
}

export async function updateTenantPlan(db: Firestore, tenantId: string, plan: TenantPlan): Promise<void> {
  await db.collection('tenants').doc(tenantId).set(
    { plan, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
  const inherited = await db
    .collection('tenants')
    .where('inheritedFromTenantId', '==', tenantId)
    .limit(50)
    .get();
  for (const child of inherited.docs) {
    await child.ref.set({ plan, updatedAt: FieldValue.serverTimestamp() }, { merge: true });
    await updateTenantBillingState(db, child.id, { plan });
  }
}

/**
 * Lazily applies expired trial/paid periods on access. Paystack one-time
 * periods and app trials revert the workspace to Foundation unless a
 * still-active Paystack subscription period remains.
 */
export async function expireBillingIfDue(
  db: Firestore,
  tenantId: string,
): Promise<TenantBillingState> {
  const billing = await getTenantBillingState(db, tenantId);
  if (!billing.currentPeriodEnd) return billing;
  const now = Date.now();
  const endMs = Date.parse(billing.currentPeriodEnd);
  if (!Number.isFinite(endMs) || endMs > now) return billing;
  if (billing.provider !== 'paystack' && billing.provider !== 'trial') return billing;
  if (billing.provider === 'paystack' && billing.paystackSubscriptionCode && billing.status !== 'canceled') {
    // Paystack recurring subscription: allow a 3-day grace for renewal webhooks.
    if (now < endMs + 3 * 86_400_000) return billing;
  }
  if (billing.status === 'past_due' && billing.graceUntil && Date.parse(billing.graceUntil) > now) {
    return billing;
  }
  if (billing.status === 'canceled' && billing.plan === 'foundation') return billing;
  if (billing.status === 'active' || billing.status === 'trialing' || billing.status === 'past_due' || billing.status === 'canceled') {
    const expiredTrial = billing.status === 'trialing' || billing.provider === 'trial';
    const next = await updateTenantBillingState(db, tenantId, {
      status: 'canceled',
      plan: 'foundation',
      cancelAtPeriodEnd: false,
      canceledAt: new Date().toISOString(),
    });
    await updateTenantPlan(db, tenantId, 'foundation');
    const previousPlan = billing.plan;
    await appendBillingEvent(db, {
      tenantId,
      type: expiredTrial ? 'subscription.trial_expired' : 'subscription.canceled',
      source: 'system',
      summary: expiredTrial
        ? 'Trial ended; workspace reverted to Foundation.'
        : 'Subscription period ended; workspace reverted to Foundation.',
      data: { from: previousPlan, to: 'foundation' },
    });
    if (previousPlan !== 'foundation') {
      await appendBillingEvent(db, {
        tenantId,
        type: 'plan.downgraded',
        source: 'system',
        summary: `Plan downgraded from ${previousPlan} to Foundation after period end.`,
        data: { from: previousPlan, to: 'foundation' },
      });
    }
    return next;
  }
  return billing;
}

export interface BillingLedgerInput {
  tenantId: string;
  type: BillingEventType;
  source: BillingEventRecord['source'];
  actorUid?: string | null;
  providerEventId?: string | null;
  summary: string;
  data?: Record<string, unknown>;
  createdAt?: string;
}

export async function appendBillingEvent(
  db: Firestore,
  input: BillingLedgerInput,
): Promise<BillingEventRecord> {
  const createdAt = input.createdAt ?? new Date().toISOString();
  const deterministic = Boolean(input.providerEventId);
  const id = deterministic
    ? `evt-${createHash('sha256')
        .update(`${input.providerEventId}|${input.type}|${input.summary}`)
        .digest('hex')
        .slice(0, 24)}`
    : `evt-${createHash('sha256')
        .update(`${input.tenantId}|${input.type}|${createdAt}|${Math.random()}`)
        .digest('hex')
        .slice(0, 24)}`;
  const cleanData = input.data
    ? (JSON.parse(JSON.stringify(input.data)) as Record<string, unknown>)
    : {};
  const record: BillingEventRecord = {
    id,
    tenantId: input.tenantId,
    type: input.type,
    source: input.source,
    actorUid: input.actorUid ?? null,
    providerEventId: input.providerEventId ?? null,
    summary: input.summary.slice(0, 1000),
    data: cleanData,
    createdAt,
  };
  await db
    .collection('tenants')
    .doc(input.tenantId)
    .collection('billingEvents')
    .doc(id)
    .set({ ...record, recordedAt: FieldValue.serverTimestamp() }, { merge: true });
  return record;
}

export async function saveUsageSnapshot(
  db: Firestore,
  tenantId: string,
  usage: { identities?: number; rules?: number; members?: number; tenants?: number; aiQueries?: number },
): Promise<void> {
  await db
    .collection('tenants')
    .doc(tenantId)
    .collection('billing')
    .doc('usage')
    .set(
      {
        ...usage,
        reportedAt: new Date().toISOString(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
}

export async function getUsageSnapshot(
  db: Firestore,
  tenantId: string,
): Promise<{ identities: number; rules: number; members: number; tenants: number; aiQueries: number }> {
  const snap = await db.collection('tenants').doc(tenantId).collection('billing').doc('usage').get();
  const data = snap.exists ? (snap.data() as Record<string, unknown>) : {};
  return {
    identities: Number(data.identities) || 0,
    rules: Number(data.rules) || 0,
    members: Number(data.members) || 0,
    tenants: Number(data.tenants) || 0,
    aiQueries: Number(data.aiQueries) || 0,
  };
}

export async function listTenantInvoices(
  db: Firestore,
  tenantId: string,
): Promise<NormalizedPaystackInvoice[]> {
  const snap = await db
    .collection('tenants')
    .doc(tenantId)
    .collection('invoices')
    .orderBy('createdAt', 'desc')
    .limit(25)
    .get()
    .catch(() => null);
  if (!snap) return [];
  return snap.docs.map((docSnap) => docSnap.data() as unknown as NormalizedPaystackInvoice);
}

export async function listTenantBillingEvents(
  db: Firestore,
  tenantId: string,
): Promise<BillingEventRecord[]> {
  const snap = await db
    .collection('tenants')
    .doc(tenantId)
    .collection('billingEvents')
    .orderBy('createdAt', 'desc')
    .limit(100)
    .get()
    .catch(() => null);
  if (!snap) return [];
  return snap.docs.map((docSnap) => docSnap.data() as unknown as BillingEventRecord);
}

async function upsertInvoiceRecord(
  db: Firestore,
  tenantId: string,
  invoice: NormalizedPaystackInvoice,
): Promise<void> {
  if (!invoice.invoiceId) return;
  const { original: _original, ...stored } = invoice;
  await Promise.all([
    db
      .collection('tenants')
      .doc(tenantId)
      .collection('invoices')
      .doc(invoice.invoiceId)
      .set({ ...stored, tenantId, updatedAt: new Date().toISOString() }, { merge: true }),
    db.collection('billingInvoices').doc(invoice.invoiceId).set(
      {
        invoiceId: invoice.invoiceId,
        tenantId,
        customerCode: invoice.customerCode,
        subscriptionCode: invoice.subscriptionCode,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    ),
  ]);
}

async function writePaystackEventState(
  db: Firestore,
  eventId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  await db.collection('paystackEvents').doc(eventId).set(
    { ...patch, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
}

// --- Transaction storage and fulfillment ------------------------------------

export interface BillingTransactionRecord {
  reference: string;
  tenantId: string;
  plan: TenantPlan;
  interval: BillingInterval;
  currency: PaystackCurrency;
  amountMinor: number;
  kind: 'checkout' | 'renewal' | 'change';
  fromPlan?: TenantPlan | null;
  status: 'pending' | 'success' | 'failed' | 'abandoned' | 'verification_failed';
  createdBy: string;
  email: string;
  authorizationUrl?: string | null;
  accessCode?: string | null;
  channel?: string | null;
  gatewayResponse?: string | null;
  paidAt?: string | null;
  createdAt: string;
  updatedAt?: string;
}

export async function saveBillingTransaction(
  db: Firestore,
  record: BillingTransactionRecord,
): Promise<void> {
  await db.collection('billingTransactions').doc(record.reference).set(
    {
      ...record,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
}

function periodDays(interval: BillingInterval): number {
  return interval === 'year' ? 365 : 30;
}

function addPeriod(fromIso: string | null, interval: BillingInterval, nowMs = Date.now()): string {
  const baseMs = fromIso ? Date.parse(fromIso) : NaN;
  const start = Number.isFinite(baseMs) && baseMs > nowMs ? baseMs : nowMs;
  return new Date(start + periodDays(interval) * 86_400_000).toISOString();
}

export interface FulfillResult {
  activated: boolean;
  alreadyProcessed: boolean;
  tenantId: string;
  reason?: string;
  plan?: TenantPlan;
}

export async function fulfillPaystackTransaction(
  db: Firestore,
  reference: string,
  transaction: NormalizedPaystackTransaction,
  actor?: { uid?: string | null; source?: 'paystack' | 'app' | 'system' },
): Promise<FulfillResult> {
  const txRef = db.collection('billingTransactions').doc(reference);
  const txSnap = await txRef.get();
  if (!txSnap.exists) {
    return { activated: false, alreadyProcessed: false, tenantId: '', reason: 'transaction_not_found' };
  }
  const expected = txSnap.data() as BillingTransactionRecord;
  const tenantId = expected.tenantId;
  if (expected.status === 'success') {
    return { activated: true, alreadyProcessed: true, tenantId, plan: expected.plan };
  }
  if (transaction.status !== 'success') {
    await txRef.set(
      {
        status: transaction.status === 'abandoned' ? 'abandoned' : transaction.status === 'failed' ? 'failed' : 'pending',
        channel: transaction.channel,
        gatewayResponse: transaction.gatewayResponse,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    return { activated: false, alreadyProcessed: false, tenantId, reason: `transaction_${transaction.status}` };
  }
  if (
    transaction.amountMinor < expected.amountMinor ||
    transaction.currency !== expected.currency
  ) {
    await txRef.set(
      {
        status: 'verification_failed',
        channel: transaction.channel,
        gatewayResponse: transaction.gatewayResponse,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
    await appendBillingEvent(db, {
      tenantId,
      type: 'checkout.verification_failed',
      source: actor?.source ?? 'paystack',
      actorUid: actor?.uid ?? null,
      providerEventId: reference,
      summary: `Paystack amount/currency mismatch (expected ${expected.amountMinor} ${expected.currency}, got ${transaction.amountMinor} ${transaction.currency}).`,
      data: { reference, expected: expected.amountMinor, received: transaction.amountMinor, currency: transaction.currency },
    });
    return { activated: false, alreadyProcessed: false, tenantId, reason: 'amount_or_currency_mismatch' };
  }
  const paidAt = transaction.paidAt ?? new Date().toISOString();
  const now = new Date().toISOString();
  const previous = await getTenantBillingState(db, tenantId);
  const isRenewal = expected.kind === 'renewal';
  const periodStart = isRenewal && previous.currentPeriodEnd && Date.parse(previous.currentPeriodEnd) > Date.now()
    ? previous.currentPeriodEnd
    : paidAt;
  const currentPeriodEnd = isRenewal
    ? addPeriod(previous.currentPeriodEnd, expected.interval)
    : addPeriod(periodStart, expected.interval);
  const paymentMethod = normalizePaymentMethod({
    authorization: {
      last4: transaction.cardLast4,
      bank: transaction.cardBank,
      card_type: transaction.cardBrand,
      exp_month: transaction.cardExpMonth,
      exp_year: transaction.cardExpYear,
      channel: transaction.channel,
    },
  });
  await txRef.set(
    {
      status: 'success',
      channel: transaction.channel,
      gatewayResponse: transaction.gatewayResponse,
      paidAt,
      updatedAt: FieldValue.serverTimestamp(),
    },
    { merge: true },
  );
  if (transaction.customerCode) {
    await db.collection('billingCustomers').doc(transaction.customerCode).set(
      {
        customerCode: transaction.customerCode,
        tenantId,
        email: transaction.customerEmail,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  }
  const nextState = await updateTenantBillingState(db, tenantId, {
    provider: 'paystack',
    status: 'active',
    plan: expected.plan,
    interval: expected.interval,
    paystackCustomerCode: transaction.customerCode ?? previous.paystackCustomerCode,
    paystackCustomerEmail: transaction.customerEmail ?? previous.paystackCustomerEmail,
    paystackPlanCode: transaction.planCode ?? previous.paystackPlanCode,
    paystackReference: reference,
    currentPeriodStart: periodStart,
    currentPeriodEnd,
    cancelAtPeriodEnd: false,
    canceledAt: null,
    trialEndsAt: null,
    trialUsed: true,
    billingEmail: transaction.customerEmail ?? previous.billingEmail,
    paymentMethod: paymentMethod ?? previous.paymentMethod,
    lastPaymentStatus: 'paid',
    graceUntil: null,
  });
  await updateTenantPlan(db, tenantId, expected.plan);
  const invoice: NormalizedPaystackInvoice = {
    invoiceId: `inv_${reference}`,
    number: reference,
    subscriptionCode: previous.paystackSubscriptionCode,
    customerCode: transaction.customerCode,
    customerEmail: transaction.customerEmail,
    status: 'paid',
    amountDue: expected.amountMinor,
    amountPaid: transaction.amountMinor,
    amountRemaining: 0,
    currency: expected.currency,
    createdAt: now,
    dueDate: now,
    paidAt,
    periodStart,
    periodEnd: currentPeriodEnd,
    hostedInvoiceUrl: null,
    invoicePdf: null,
    attemptCount: 1,
    nextPaymentAttempt: null,
    billingReason: expected.kind === 'renewal' ? 'renewal' : expected.kind === 'change' ? 'plan_change' : 'checkout',
    description: `THREADGLASS ${BILLING_CATALOG[expected.plan].name} (${expected.interval === 'year' ? 'annual' : 'monthly'})`,
    paymentReference: reference,
    original: {},
  };
  await upsertInvoiceRecord(db, tenantId, invoice);
  const eventData = {
    reference,
    plan: expected.plan,
    interval: expected.interval,
    amountMinor: transaction.amountMinor,
    currency: expected.currency,
    channel: transaction.channel,
  };
  const record = (type: BillingEventType, summary?: string, data: Record<string, unknown> = {}) =>
    appendBillingEvent(db, {
      tenantId,
      type,
      source: actor?.source ?? 'paystack',
      actorUid: actor?.uid ?? null,
      providerEventId: `${reference}:${type}`,
      summary: summary ?? summarizeBillingEventData(type, { ...eventData, ...data }),
      data: { ...eventData, ...data },
    });
  await record('payment.succeeded');
  if (isRenewal) {
    await record('subscription.renewed');
    await record('invoice.paid');
  } else if (expected.kind === 'change') {
    await record('subscription.updated', `Plan changed to ${expected.plan} (${expected.interval}) via Paystack.`, {
      plan: expected.plan,
      from: expected.fromPlan ?? previous.plan,
    });
    if (expected.fromPlan && expected.fromPlan !== expected.plan) {
      await record('plan.changed', `Plan changed from ${expected.fromPlan} to ${expected.plan}.`, {
        from: expected.fromPlan,
        to: expected.plan,
      });
    }
    await record('invoice.paid');
  } else {
    await record('checkout.completed');
    await record('subscription.created');
    await record('subscription.activated');
    await record('invoice.paid');
  }
  if (expected.fromPlan && expected.fromPlan !== expected.plan && expected.kind !== 'change') {
    await record('plan.changed', `Plan changed from ${expected.fromPlan} to ${expected.plan}.`, {
      from: expected.fromPlan,
      to: expected.plan,
    });
  }
  emailNotifier.enqueue(
    'billing_event',
    `THREADGLASS Paystack payment received for workspace ${tenantId}: ${expected.plan} (${expected.interval}), ${transaction.amountMinor} minor units ${expected.currency}. Valid until ${nextState.currentPeriodEnd}.`,
  );
  return { activated: true, alreadyProcessed: false, tenantId, plan: expected.plan };
}

export function createPaystackReference(tenantId: string): string {
  const suffix = createHash('sha256')
    .update(`${tenantId}|${Date.now()}|${Math.random()}`)
    .digest('hex')
    .slice(0, 12)
    .toUpperCase();
  return `TG-${tenantId.slice(0, 12).replace(/[^a-zA-Z0-9]/g, '').toUpperCase()}-${suffix}`;
}

// --- Webhook processing ------------------------------------------------------

const KNOWN_PAYSTACK_EVENTS: Record<string, true> = {
  'charge.success': true,
  'charge.failed': true,
  'subscription.create': true,
  'subscription.not_renew': true,
  'subscription.disable': true,
  'subscription.enable': true,
  'invoice.create': true,
  'invoice.update': true,
  'invoice.payment_failed': true,
  'invoice.payment_required': true,
  'refund.processed': true,
  'refund.pending': true,
  'refund.failed': true,
  'charge.dispute.create': true,
  'charge.dispute.resolve': true,
};

async function resolveTenantForPaystackEvent(
  db: Firestore,
  event: PaystackEventEnvelope,
): Promise<string | null> {
  const data = event.data;
  const metadata =
    data.metadata && typeof data.metadata === 'object' && !Array.isArray(data.metadata)
      ? (data.metadata as Record<string, unknown>)
      : {};
  const direct =
    typeof metadata.tenantId === 'string'
      ? metadata.tenantId
      : typeof metadata.tenant_id === 'string'
        ? metadata.tenant_id
        : null;
  if (direct && /^[a-zA-Z0-9_-]{1,128}$/.test(direct)) return direct;
  const reference =
    typeof data.reference === 'string'
      ? data.reference
      : data.transaction && typeof data.transaction === 'object'
        ? String((data.transaction as Record<string, unknown>).reference || '') || null
        : null;
  if (reference) {
    const tx = await db.collection('billingTransactions').doc(reference).get();
    const tenantId = tx.exists ? tx.data()?.tenantId : null;
    if (typeof tenantId === 'string' && tenantId) return tenantId;
  }
  const customer =
    data.customer && typeof data.customer === 'object'
      ? (data.customer as Record<string, unknown>)
      : {};
  const customerCode =
    typeof customer.customer_code === 'string'
      ? customer.customer_code
      : typeof data.customer === 'string'
        ? data.customer
        : null;
  if (customerCode) {
    const snap = await db.collection('billingCustomers').doc(customerCode).get();
    const tenantId = snap.exists ? snap.data()?.tenantId : null;
    if (typeof tenantId === 'string' && tenantId) return tenantId;
  }
  const subscriptionCode =
    typeof data.subscription_code === 'string'
      ? data.subscription_code
      : data.subscription && typeof data.subscription === 'object'
        ? String((data.subscription as Record<string, unknown>).subscription_code || '') || null
        : typeof data.subscription === 'string'
          ? data.subscription
          : null;
  if (subscriptionCode) {
    const snap = await db.collection('billingSubscriptions').doc(subscriptionCode).get();
    const tenantId = snap.exists ? snap.data()?.tenantId : null;
    if (typeof tenantId === 'string' && tenantId) return tenantId;
  }
  const invoiceCode =
    typeof data.invoice_code === 'string'
      ? data.invoice_code
      : typeof data.invoice === 'string'
        ? data.invoice
        : data.invoice && typeof data.invoice === 'object'
          ? String((data.invoice as Record<string, unknown>).invoice_code || '') || null
          : null;
  if (invoiceCode) {
    const snap = await db.collection('billingInvoices').doc(invoiceCode).get();
    const tenantId = snap.exists ? snap.data()?.tenantId : null;
    if (typeof tenantId === 'string' && tenantId) return tenantId;
  }
  return null;
}

function paystackInvoiceFromEvent(data: Record<string, unknown>): NormalizedPaystackInvoice {
  const rawInvoice =
    data.invoice && typeof data.invoice === 'object'
      ? { ...(data as Record<string, unknown>), ...(data.invoice as Record<string, unknown>) }
      : data;
  return normalizePaystackInvoice(rawInvoice);
}

export interface PaystackProcessResult {
  received: boolean;
  duplicate: boolean;
  tenantId: string | null;
  outcome: string;
  ledgerTypes: BillingEventType[];
}

export async function processPaystackEvent(
  db: Firestore,
  event: PaystackEventEnvelope,
): Promise<PaystackProcessResult> {
  const eventRef = db.collection('paystackEvents').doc(event.id);
  let claimed = false;
  let duplicate = false;
  await db.runTransaction(async (tx) => {
    const snap = await tx.get(eventRef);
    if (snap.exists) {
      const status = snap.data()?.status;
      if (status === 'processed' || status === 'unresolved' || status === 'ignored') {
        duplicate = true;
        return;
      }
      const updatedAt = snap.data()?.updatedAtMs;
      if (status === 'processing' && typeof updatedAt === 'number' && Date.now() - updatedAt < 60_000) {
        duplicate = true;
        return;
      }
    }
    claimed = true;
    tx.set(
      eventRef,
      {
        id: event.id,
        event: event.event,
        status: 'processing',
        rawHash: event.rawHash,
        updatedAtMs: Date.now(),
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    );
  });
  if (duplicate || !claimed) {
    return { received: true, duplicate: true, tenantId: null, outcome: 'duplicate', ledgerTypes: [] };
  }
  try {
    if (!Object.prototype.hasOwnProperty.call(KNOWN_PAYSTACK_EVENTS, event.event)) {
      await writePaystackEventState(db, event.id, { status: 'ignored', outcome: 'ignored' });
      return { received: true, duplicate: false, tenantId: null, outcome: 'ignored', ledgerTypes: [] };
    }
    const tenantId = await resolveTenantForPaystackEvent(db, event);
    if (!tenantId) {
      await writePaystackEventState(db, event.id, { status: 'unresolved', outcome: 'tenant_not_found' });
      return { received: true, duplicate: false, tenantId: null, outcome: 'tenant_not_found', ledgerTypes: [] };
    }
    const result = await applyPaystackEvent(db, event, tenantId);
    await writePaystackEventState(db, event.id, {
      status: result.outcome === 'ignored' ? 'ignored' : 'processed',
      tenantId,
      outcome: result.outcome,
      ledgerTypes: result.ledgerTypes,
      summary: result.summary,
    });
    return {
      received: true,
      duplicate: false,
      tenantId,
      outcome: result.outcome,
      ledgerTypes: result.ledgerTypes,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await writePaystackEventState(db, event.id, {
      status: 'failed',
      lastError: message.slice(0, 300),
    }).catch(() => undefined);
    throw error;
  }
}

async function applyPaystackEvent(
  db: Firestore,
  event: PaystackEventEnvelope,
  tenantId: string,
): Promise<{ outcome: string; ledgerTypes: BillingEventType[]; summary: string }> {
  const data = event.data;
  const previous = await getTenantBillingState(db, tenantId);
  const nowIso = new Date().toISOString();
  const ledger: Array<{ type: BillingEventType; summary?: string; data?: Record<string, unknown> }> = [];
  let outcome = 'processed';
  let emailSummary: string | null = null;
  const recordLedger = (type: BillingEventType, payload: Record<string, unknown> = {}, summary?: string) => {
    ledger.push({ type, data: payload, summary: summary ?? summarizeBillingEventData(type, payload) });
  };

  switch (event.event) {
    case 'charge.success': {
      const tx = normalizePaystackTransaction(data);
      const metadata =
        data.metadata && typeof data.metadata === 'object' && !Array.isArray(data.metadata)
          ? (data.metadata as Record<string, unknown>)
          : {};
      const reference = tx.reference || (typeof metadata.reference === 'string' ? metadata.reference : '');
      const txSnap = reference ? await db.collection('billingTransactions').doc(reference).get() : null;
      if (txSnap?.exists) {
        const fulfilled = await fulfillPaystackTransaction(db, reference, tx, {
          uid: null,
          source: 'paystack',
        });
        if (!fulfilled.activated) {
          recordLedger('checkout.verification_failed', {
            reference,
            reason: fulfilled.reason ?? 'verification_failed',
            amountMinor: tx.amountMinor,
            currency: tx.currency,
          });
          outcome = fulfilled.reason ?? 'verification_failed';
        } else if (fulfilled.alreadyProcessed) {
          outcome = 'duplicate_transaction';
        } else {
          recordLedger('payment.succeeded', {
            reference,
            amountMinor: tx.amountMinor,
            currency: tx.currency,
            channel: tx.channel,
          });
          emailSummary = `THREADGLASS Paystack payment verified for workspace ${tenantId}: ${fulfilled.plan ?? previous.plan} (${tx.amountMinor} ${tx.currency}).`;
        }
      } else {
        // Renewal or subscription charge that was not created through our
        // checkout initializer: verify against current plan/interval.
        const plan = metadata.plan === 'professional' || metadata.plan === 'enterprise'
          ? metadata.plan
          : previous.plan;
        const interval =
          normalizeBillingInterval(metadata.interval) ?? previous.interval ?? 'month';
        if (!BILLING_CATALOG[plan].paid) {
          outcome = 'ignored_non_billable_charge';
          break;
        }
        const expectedMinor = getPlanPrice(plan, interval)?.amountCents
          ? Math.round(
              getPlanPrice(plan, interval)!.amountCents *
                (transactionCurrencyRate(tx.currency)),
            )
          : tx.amountMinor;
        if (tx.amountMinor < expectedMinor || tx.currency !== normalizePaystackCurrency(data.currency)) {
          recordLedger('checkout.verification_failed', {
            reference,
            reason: 'amount_or_currency_mismatch',
            amountMinor: tx.amountMinor,
            currency: tx.currency,
          });
          outcome = 'amount_or_currency_mismatch';
          break;
        }
        const syntheticRef = reference || createPaystackReference(tenantId);
        await saveBillingTransaction(db, {
          reference: syntheticRef,
          tenantId,
          plan,
          interval,
          currency: tx.currency,
          amountMinor: tx.amountMinor,
          kind: previous.currentPeriodEnd ? 'renewal' : 'checkout',
          status: 'pending',
          createdBy: 'paystack-webhook',
          email: tx.customerEmail ?? previous.billingEmail ?? '',
          createdAt: nowIso,
        });
        const fulfilled = await fulfillPaystackTransaction(db, syntheticRef, tx, {
          uid: null,
          source: 'paystack',
        });
        recordLedger('payment.succeeded', {
          reference: syntheticRef,
          amountMinor: tx.amountMinor,
          currency: tx.currency,
          channel: tx.channel,
        });
        outcome = fulfilled.activated ? 'processed' : fulfilled.reason ?? 'verification_failed';
      }
      break;
    }
    case 'charge.failed': {
      const tx = normalizePaystackTransaction(data);
      const metadata =
        data.metadata && typeof data.metadata === 'object' && !Array.isArray(data.metadata)
          ? (data.metadata as Record<string, unknown>)
          : {};
      const reference = tx.reference || (typeof metadata.reference === 'string' ? metadata.reference : '');
      if (reference) {
        await db.collection('billingTransactions').doc(reference).set(
          {
            status: 'failed',
            channel: tx.channel,
            gatewayResponse: tx.gatewayResponse,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      }
      const txSnap = reference ? await db.collection('billingTransactions').doc(reference).get() : null;
      const kind = txSnap?.exists ? (txSnap.data() as BillingTransactionRecord).kind : 'checkout';
      if (kind !== 'checkout' && previous.status === 'active') {
        await updateTenantBillingState(db, tenantId, {
          status: 'past_due',
          lastPaymentStatus: 'failed',
          graceUntil: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        });
      } else {
        await updateTenantBillingState(db, tenantId, { lastPaymentStatus: 'failed' });
      }
      recordLedger('payment.failed', {
        reference,
        amountMinor: tx.amountMinor,
        currency: tx.currency,
        reason: tx.gatewayResponse,
      });
      if (kind !== 'checkout') {
        recordLedger('invoice.payment_failed', {
          reference,
          amountMinor: tx.amountMinor,
          currency: tx.currency,
        });
      }
      emailSummary = `THREADGLASS Paystack payment failed for workspace ${tenantId} (${tx.amountMinor} ${tx.currency}): ${tx.gatewayResponse || 'declined'}.`;
      break;
    }
    case 'subscription.create': {
      const subscriptionCode =
        typeof data.subscription_code === 'string' ? data.subscription_code : null;
      const customer =
        data.customer && typeof data.customer === 'object'
          ? (data.customer as Record<string, unknown>)
          : {};
      const customerCode =
        typeof customer.customer_code === 'string' ? customer.customer_code : previous.paystackCustomerCode;
      const planObj =
        data.plan && typeof data.plan === 'object' ? (data.plan as Record<string, unknown>) : {};
      const planCode = typeof planObj.plan_code === 'string' ? planObj.plan_code : previous.paystackPlanCode;
      const interval = normalizeBillingInterval(planObj.interval) ?? previous.interval;
      const statusRaw = String(data.status || 'active');
      const status = mapPaystackSubscriptionStatus(statusRaw);
      const nextPayment = typeof data.next_payment_date === 'string' ? data.next_payment_date : null;
      if (subscriptionCode) {
        await db.collection('billingSubscriptions').doc(subscriptionCode).set(
          {
            subscriptionCode,
            tenantId,
            customerCode,
            planCode,
            status,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      }
      if (customerCode) {
        await db.collection('billingCustomers').doc(customerCode).set(
          {
            customerCode,
            tenantId,
            email: typeof customer.email === 'string' ? customer.email : previous.paystackCustomerEmail,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      }
      await updateTenantBillingState(db, tenantId, {
        provider: 'paystack',
        status,
        paystackSubscriptionCode: subscriptionCode ?? previous.paystackSubscriptionCode,
        paystackPlanCode: planCode ?? previous.paystackPlanCode,
        paystackCustomerCode: customerCode ?? previous.paystackCustomerCode,
        paystackCustomerEmail:
          typeof customer.email === 'string' ? customer.email : previous.paystackCustomerEmail,
        interval: interval ?? previous.interval,
        currentPeriodEnd:
          nextPayment && Number.isFinite(Date.parse(nextPayment))
            ? new Date(nextPayment).toISOString()
            : previous.currentPeriodEnd,
      });
      recordLedger('subscription.created', { plan: previous.plan, interval: interval ?? undefined });
      recordLedger('subscription.activated', { plan: previous.plan, interval: interval ?? undefined });
      break;
    }
    case 'subscription.not_renew': {
      await updateTenantBillingState(db, tenantId, { cancelAtPeriodEnd: true });
      recordLedger('subscription.cancel_scheduled', {
        currentPeriodEnd: previous.currentPeriodEnd ?? undefined,
      });
      break;
    }
    case 'subscription.disable': {
      const status = 'canceled';
      await updateTenantBillingState(db, tenantId, {
        status,
        cancelAtPeriodEnd: false,
        canceledAt: nowIso,
      });
      const subscriptionCode =
        typeof data.subscription_code === 'string' ? data.subscription_code : previous.paystackSubscriptionCode;
      if (subscriptionCode) {
        await db.collection('billingSubscriptions').doc(subscriptionCode).set(
          { status: 'disabled', disabledAt: nowIso, updatedAt: FieldValue.serverTimestamp() },
          { merge: true },
        );
      }
      recordLedger('subscription.canceled', { plan: previous.plan });
      recordLedger('subscription.disabled', { subscriptionCode: subscriptionCode ?? undefined });
      const periodEndMs = previous.currentPeriodEnd ? Date.parse(previous.currentPeriodEnd) : NaN;
      if (!Number.isFinite(periodEndMs) || periodEndMs <= Date.now()) {
        await updateTenantPlan(db, tenantId, 'foundation');
        await updateTenantBillingState(db, tenantId, { plan: 'foundation' });
        recordLedger('plan.downgraded', { from: previous.plan, to: 'foundation' });
      }
      emailSummary = `THREADGLASS Paystack subscription disabled for workspace ${tenantId}.`;
      break;
    }
    case 'subscription.enable': {
      const status = mapPaystackSubscriptionStatus(data.status || 'active');
      await updateTenantBillingState(db, tenantId, {
        status: status === 'canceled' ? 'active' : status,
        cancelAtPeriodEnd: false,
        canceledAt: null,
      });
      recordLedger('subscription.resumed', { plan: previous.plan });
      break;
    }
    case 'invoice.create':
    case 'invoice.update':
    case 'invoice.payment_required':
    case 'invoice.payment_failed': {
      const invoice = paystackInvoiceFromEvent(data);
      let status = invoice.status;
      if (event.event === 'invoice.payment_failed') status = 'failed';
      const normalized = { ...invoice, status } as NormalizedPaystackInvoice;
      if (normalized.invoiceId) await upsertInvoiceRecord(db, tenantId, normalized);
      const amountMinor = normalized.amountPaid || normalized.amountDue;
      if (event.event === 'invoice.payment_failed' || status === 'failed') {
        await updateTenantBillingState(db, tenantId, {
          lastPaymentStatus: 'failed',
          lastInvoiceId: normalized.invoiceId || previous.lastInvoiceId,
          status: 'past_due',
          graceUntil: new Date(Date.now() + 7 * 86_400_000).toISOString(),
        });
        recordLedger('invoice.payment_failed', {
          invoiceId: normalized.invoiceId,
          amountMinor,
          currency: normalized.currency,
        });
        emailSummary = `THREADGLASS invoice ${normalized.number ?? normalized.invoiceId} payment failed for workspace ${tenantId} (${amountMinor} ${normalized.currency}).`;
      } else if (status === 'paid') {
        const interval = previous.interval ?? 'month';
        const periodEnd =
          normalized.periodEnd && Number.isFinite(Date.parse(normalized.periodEnd))
            ? new Date(normalized.periodEnd).toISOString()
            : addPeriod(previous.currentPeriodEnd, interval);
        const customerCode = normalized.customerCode ?? previous.paystackCustomerCode;
        const subscriptionCode = normalized.subscriptionCode ?? previous.paystackSubscriptionCode;
        if (customerCode) {
          await db.collection('billingCustomers').doc(customerCode).set(
            { customerCode, tenantId, email: normalized.customerEmail, updatedAt: FieldValue.serverTimestamp() },
            { merge: true },
          );
        }
        if (subscriptionCode) {
          await db.collection('billingSubscriptions').doc(subscriptionCode).set(
            { subscriptionCode, tenantId, customerCode, updatedAt: FieldValue.serverTimestamp() },
            { merge: true },
          );
        }
        await updateTenantBillingState(db, tenantId, {
          provider: 'paystack',
          status: 'active',
          cancelAtPeriodEnd: false,
          canceledAt: null,
          trialEndsAt: null,
          trialUsed: true,
          lastInvoiceId: normalized.invoiceId || previous.lastInvoiceId,
          lastPaymentStatus: 'paid',
          graceUntil: null,
          paystackCustomerCode: customerCode,
          paystackSubscriptionCode: subscriptionCode,
          paystackCustomerEmail: normalized.customerEmail ?? previous.paystackCustomerEmail,
          billingEmail: normalized.customerEmail ?? previous.billingEmail,
          currentPeriodEnd: periodEnd,
          paystackReference: normalized.paymentReference ?? previous.paystackReference,
        });
        await updateTenantPlan(db, tenantId, previous.plan);
        recordLedger('invoice.paid', {
          invoiceId: normalized.invoiceId,
          amountMinor,
          currency: normalized.currency,
        });
        recordLedger('invoice.payment_succeeded', {
          invoiceId: normalized.invoiceId,
          amountMinor,
          currency: normalized.currency,
        });
        recordLedger('subscription.renewed', {
          plan: previous.plan,
          interval,
          amountMinor,
          currency: normalized.currency,
        });
        emailSummary = `THREADGLASS invoice ${normalized.number ?? normalized.invoiceId} paid for workspace ${tenantId}: ${amountMinor} ${normalized.currency}.`;
      } else if (event.event === 'invoice.update' || event.event === 'invoice.create') {
        recordLedger('invoice.created', {
          invoiceId: normalized.invoiceId,
          amountMinor: normalized.amountDue,
          currency: normalized.currency,
          status: normalized.status,
        });
        await updateTenantBillingState(db, tenantId, {
          lastInvoiceId: normalized.invoiceId || previous.lastInvoiceId,
        });
      }
      break;
    }
    case 'refund.processed':
    case 'refund.pending':
    case 'refund.failed': {
      const status = event.event === 'refund.failed' ? 'failed' : event.event === 'refund.pending' ? 'pending' : 'processed';
      recordLedger('refund.created', {
        amountMinor: typeof data.amount === 'number' ? data.amount : undefined,
        currency: normalizePaystackCurrency(data.currency),
        status,
        reference: typeof data.reference === 'string' ? data.reference : undefined,
      });
      break;
    }
    case 'charge.dispute.create':
    case 'charge.dispute.resolve': {
      const isOpen = event.event === 'charge.dispute.create';
      recordLedger(isOpen ? 'dispute.created' : 'dispute.closed', {
        amountMinor: typeof data.amount === 'number' ? data.amount : undefined,
        currency: normalizePaystackCurrency(data.currency),
        status: typeof data.resolution === 'string' ? data.resolution : typeof data.status === 'string' ? data.status : undefined,
      });
      if (isOpen) {
        emailSummary = `THREADGLASS Paystack payment dispute opened for workspace ${tenantId}.`;
      }
      break;
    }
    default:
      outcome = 'ignored';
      break;
  }

  for (const entry of ledger) {
    await appendBillingEvent(db, {
      tenantId,
      type: entry.type,
      source: 'paystack',
      providerEventId: event.id,
      summary: entry.summary ?? summarizeBillingEventData(entry.type, entry.data),
      data: { paystackEvent: event.event, ...entry.data },
    });
  }
  if (emailSummary) {
    emailNotifier.enqueue('billing_event', emailSummary);
  }
  return {
    outcome,
    ledgerTypes: ledger.map((entry) => entry.type),
    summary: ledger[0]?.summary ?? `${event.event} processed`,
  };
}

function transactionCurrencyRate(currency: PaystackCurrency): number {
  switch (currency) {
    case 'NGN':
      return 1580;
    case 'GHS':
      return 15.2;
    case 'KES':
      return 129;
    case 'ZAR':
      return 18.4;
    default:
      return 1;
  }
}
