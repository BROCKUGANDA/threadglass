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
  type NormalizedInvoice,
  type NormalizedSubscription,
  type PaymentMethodSummary,
  type TenantBillingState,
  summarizeBillingEventData,
  getPlanPrice,
  mapStripeSubscriptionStatus,
  normalizePaymentMethod,
  normalizeStripeInvoice,
  normalizeStripeSubscription,
} from '../src/engine/billing.ts';
import type { TenantPlan } from '../src/engine/plans.ts';

const STRIPE_API_BASE = 'https://api.stripe.com/v1';
const STRIPE_API_TIMEOUT_MS = 15_000;
const SIGNATURE_TOLERANCE_SECONDS = 300;

export interface StripeRuntimeConfig {
  secretKey: string | null;
  webhookSecret: string | null;
  appUrl: string;
}

export function readStripeConfig(env: NodeJS.ProcessEnv = process.env): StripeRuntimeConfig {
  const appUrl = (env.APP_URL || 'https://threadglass.aiazimara.com').replace(/\/+$/, '');
  return {
    secretKey: env.STRIPE_SECRET_KEY?.trim() || null,
    webhookSecret: env.STRIPE_WEBHOOK_SECRET?.trim() || null,
    appUrl,
  };
}

export function isStripeConfigured(config: StripeRuntimeConfig): boolean {
  return Boolean(config.secretKey);
}

export class StripeApiError extends Error {
  status: number;
  code: string;
  type: string;

  constructor(status: number, code: string, message: string, type = 'stripe_error') {
    super(message);
    this.name = 'StripeApiError';
    this.status = status;
    this.code = code;
    this.type = type;
  }
}

export function encodeStripeParams(input: Record<string, unknown>): URLSearchParams {
  const params = new URLSearchParams();
  const appendValue = (key: string, value: unknown): void => {
    if (value === undefined || value === null) return;
    if (Array.isArray(value)) {
      value.forEach((entry, index) => appendValue(`${key}[${index}]`, entry));
      return;
    }
    if (typeof value === 'object') {
      for (const [childKey, childValue] of Object.entries(value as Record<string, unknown>)) {
        appendValue(`${key}[${childKey}]`, childValue);
      }
      return;
    }
    if (typeof value === 'boolean') {
      params.append(key, value ? 'true' : 'false');
      return;
    }
    params.append(key, String(value));
  };
  for (const [key, value] of Object.entries(input)) {
    appendValue(key, value);
  }
  return params;
}

export async function stripeRequest<T>(
  config: StripeRuntimeConfig,
  method: 'GET' | 'POST' | 'DELETE',
  path: string,
  params?: Record<string, unknown>,
  options: { idempotencyKey?: string } = {},
): Promise<T> {
  if (!config.secretKey) {
    throw new StripeApiError(503, 'billing_not_configured', 'Stripe billing is not configured.');
  }
  const encoded = params ? encodeStripeParams(params).toString() : '';
  const url =
    method === 'GET' && encoded
      ? `${STRIPE_API_BASE}${path}${path.includes('?') ? '&' : '?'}${encoded}`
      : `${STRIPE_API_BASE}${path}`;
  const headers: Record<string, string> = {
    Authorization: `Bearer ${config.secretKey}`,
    'Content-Type': 'application/x-www-form-urlencoded',
    'Stripe-Version': '2024-06-20',
  };
  if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;
  let response: Response;
  try {
    response = await fetch(url, {
      method,
      headers,
      body: method === 'POST' ? encoded : undefined,
      signal: AbortSignal.timeout(STRIPE_API_TIMEOUT_MS),
    });
  } catch (error) {
    throw new StripeApiError(
      503,
      'stripe_unreachable',
      error instanceof Error ? `Stripe request failed: ${error.message}` : 'Stripe request failed.',
    );
  }
  const text = await response.text().catch(() => '');
  let body: Record<string, unknown> = {};
  try {
    body = text ? (JSON.parse(text) as Record<string, unknown>) : {};
  } catch {
    body = {};
  }
  if (!response.ok) {
    const errorObj =
      body.error && typeof body.error === 'object'
        ? (body.error as Record<string, unknown>)
        : {};
    throw new StripeApiError(
      response.status,
      typeof errorObj.code === 'string' ? errorObj.code : `stripe_http_${response.status}`,
      typeof errorObj.message === 'string' ? errorObj.message : `Stripe API responded ${response.status}.`,
      typeof errorObj.type === 'string' ? errorObj.type : 'stripe_error',
    );
  }
  return body as T;
}

export function verifyStripeSignature(
  payload: string | Buffer,
  signatureHeader: string | undefined,
  webhookSecret: string,
  toleranceSeconds = SIGNATURE_TOLERANCE_SECONDS,
  nowSeconds = Math.floor(Date.now() / 1000),
): boolean {
  if (!signatureHeader || !webhookSecret) return false;
  const parts = signatureHeader.split(',').map((part) => part.trim());
  let timestamp: number | null = null;
  const signatures: string[] = [];
  for (const part of parts) {
    const [key, value] = part.split('=');
    if (key === 't' && value) timestamp = Number(value);
    if (key === 'v1' && value) signatures.push(value);
  }
  if (!timestamp || !Number.isFinite(timestamp) || signatures.length === 0) return false;
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) return false;
  const body = typeof payload === 'string' ? payload : payload.toString('utf8');
  const expected = createHmac('sha256', webhookSecret)
    .update(`${timestamp}.${body}`)
    .digest('hex');
  const expectedBuf = Buffer.from(expected, 'utf8');
  return signatures.some((candidate) => {
    const candidateBuf = Buffer.from(candidate, 'utf8');
    return candidateBuf.length === expectedBuf.length && timingSafeEqual(candidateBuf, expectedBuf);
  });
}

export interface StripeEventEnvelope {
  id: string;
  type: string;
  created?: number;
  data: { object: Record<string, unknown> };
}

export function parseStripeEvent(
  rawBody: Buffer | string,
  signatureHeader: string | undefined,
  webhookSecret: string | null,
  nowSeconds = Math.floor(Date.now() / 1000),
): StripeEventEnvelope {
  if (!webhookSecret) {
    throw new StripeApiError(503, 'billing_webhook_unconfigured', 'Stripe webhook secret is not configured.');
  }
  if (!verifyStripeSignature(rawBody, signatureHeader, webhookSecret, SIGNATURE_TOLERANCE_SECONDS, nowSeconds)) {
    throw new StripeApiError(400, 'invalid_webhook_signature', 'Stripe webhook signature verification failed.');
  }
  const body = typeof rawBody === 'string' ? rawBody : rawBody.toString('utf8');
  let parsed: unknown;
  try {
    parsed = JSON.parse(body);
  } catch {
    throw new StripeApiError(400, 'invalid_webhook_payload', 'Stripe webhook payload is not valid JSON.');
  }
  const envelope = parsed as Partial<StripeEventEnvelope>;
  if (
    !envelope ||
    typeof envelope.id !== 'string' ||
    typeof envelope.type !== 'string' ||
    !envelope.data ||
    typeof envelope.data.object !== 'object' ||
    envelope.data.object === null
  ) {
    throw new StripeApiError(400, 'invalid_webhook_event', 'Stripe webhook event shape is invalid.');
  }
  return envelope as StripeEventEnvelope;
}

// --- Stripe catalog helpers -------------------------------------------------

const stripePriceCache = new Map<string, string>();

export async function ensureStripePrice(
  config: StripeRuntimeConfig,
  plan: TenantPlan,
  interval: BillingInterval,
  env: NodeJS.ProcessEnv = process.env,
): Promise<string> {
  const price = getPlanPrice(plan, interval);
  if (!price) {
    throw new StripeApiError(422, 'plan_not_billable', 'This plan does not have a paid price.');
  }
  const envPrice = env[price.envKey]?.trim();
  if (envPrice) return envPrice;
  if (stripePriceCache.has(price.lookupKey)) return stripePriceCache.get(price.lookupKey)!;
  const existing = await stripeRequest<{ data?: Array<{ id?: string }> }>(
    config,
    'GET',
    '/prices',
    { active: true, limit: 1, 'lookup_keys[]': price.lookupKey },
  ).catch(() => ({ data: [] }));
  const found = existing.data?.[0]?.id;
  if (found) {
    stripePriceCache.set(price.lookupKey, found);
    return found;
  }
  const definition = BILLING_CATALOG[plan];
  const product = await stripeRequest<{ id: string }>(
    config,
    'POST',
    '/products',
    {
      name: `THREADGLASS ${definition.name}`,
      description: definition.description,
      metadata: { threadglass_plan: plan },
    },
    { idempotencyKey: `threadglass-product-${plan}` },
  );
  const created = await stripeRequest<{ id: string }>(
    config,
    'POST',
    '/prices',
    {
      product: product.id,
      unit_amount: price.amountCents,
      currency: price.currency,
      recurring: { interval },
      lookup_key: price.lookupKey,
      transfer_lookup_key: true,
      metadata: { threadglass_plan: plan, threadglass_interval: interval },
    },
    { idempotencyKey: `threadglass-price-${price.lookupKey}-${price.amountCents}` },
  );
  stripePriceCache.set(price.lookupKey, created.id);
  return created.id;
}

export async function ensureStripeCustomer(
  db: Firestore,
  config: StripeRuntimeConfig,
  params: { tenantId: string; tenantName: string; email?: string | null; existingCustomerId?: string | null },
): Promise<string> {
  if (params.existingCustomerId) return params.existingCustomerId;
  const customer = await stripeRequest<{ id: string }>(
    config,
    'POST',
    '/customers',
    {
      name: `THREADGLASS · ${params.tenantName}`.slice(0, 120),
      email: params.email || undefined,
      description: `THREADGLASS workspace ${params.tenantId}`,
      metadata: { tenantId: params.tenantId },
    },
    { idempotencyKey: `threadglass-customer-${params.tenantId}` },
  );
  await db.collection('billingCustomers').doc(customer.id).set(
    { customerId: customer.id, tenantId: params.tenantId, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
  return customer.id;
}

export async function createCheckoutSession(
  config: StripeRuntimeConfig,
  env: NodeJS.ProcessEnv,
  params: {
    tenantId: string;
    tenantSlug: string;
    tenantName: string;
    plan: TenantPlan;
    interval: BillingInterval;
    customerId: string;
    email?: string | null;
  },
): Promise<{ id: string; url: string }> {
  const priceId = await ensureStripePrice(config, params.plan, params.interval, env);
  const definition = BILLING_CATALOG[params.plan];
  const returnBase = `${config.appUrl}/?billing=success&tenant=${encodeURIComponent(params.tenantSlug || params.tenantId)}`;
  const cancelUrl = `${config.appUrl}/?billing=canceled&tenant=${encodeURIComponent(params.tenantSlug || params.tenantId)}`;
  const metadata = {
    tenantId: params.tenantId,
    plan: params.plan,
    interval: params.interval,
  };
  const body: Record<string, unknown> = {
    mode: 'subscription',
    customer: params.customerId,
    client_reference_id: params.tenantId,
    line_items: [{ price: priceId, quantity: 1 }],
    success_url: `${returnBase}&session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: cancelUrl,
    allow_promotion_codes: true,
    billing_address_collection: 'auto',
    customer_update: { name: 'auto', address: 'auto' },
    subscription_data: {
      metadata,
      ...(definition.trialDays > 0 ? { trial_period_days: definition.trialDays } : {}),
    },
    metadata,
  };
  const session = await stripeRequest<{ id?: string; url?: string }>(
    config,
    'POST',
    '/checkout/sessions',
    body,
    { idempotencyKey: `threadglass-checkout-${params.tenantId}-${params.plan}-${params.interval}-${Math.floor(Date.now() / 60_000)}` },
  );
  if (!session.id || !session.url) {
    throw new StripeApiError(502, 'checkout_session_invalid', 'Stripe did not return a checkout URL.');
  }
  return { id: session.id, url: session.url };
}

export async function createPortalSession(
  config: StripeRuntimeConfig,
  params: { customerId: string; returnUrl: string },
): Promise<{ url: string }> {
  const session = await stripeRequest<{ url?: string }>(config, 'POST', '/billing_portal/sessions', {
    customer: params.customerId,
    return_url: params.returnUrl,
  });
  if (!session.url) {
    throw new StripeApiError(502, 'portal_session_invalid', 'Stripe did not return a billing portal URL.');
  }
  return { url: session.url };
}

export async function changeSubscriptionPlan(
  config: StripeRuntimeConfig,
  env: NodeJS.ProcessEnv,
  params: {
    subscriptionId: string;
    tenantId: string;
    plan: TenantPlan;
    interval: BillingInterval;
  },
): Promise<Record<string, unknown>> {
  const subscription = await stripeRequest<{
    items?: { data?: Array<{ id?: string }> };
  }>(config, 'GET', `/subscriptions/${encodeURIComponent(params.subscriptionId)}`);
  const itemId = subscription.items?.data?.[0]?.id;
  if (!itemId) {
    throw new StripeApiError(422, 'subscription_item_missing', 'Stripe subscription has no billable item.');
  }
  const priceId = await ensureStripePrice(config, params.plan, params.interval, env);
  return stripeRequest<Record<string, unknown>>(
    config,
    'POST',
    `/subscriptions/${encodeURIComponent(params.subscriptionId)}`,
    {
      items: { 0: { id: itemId, price: priceId } },
      proration_behavior: 'create_prorations',
      cancel_at_period_end: false,
      metadata: { tenantId: params.tenantId, plan: params.plan, interval: params.interval },
    },
    { idempotencyKey: `threadglass-change-${params.subscriptionId}-${params.plan}-${params.interval}-${Math.floor(Date.now() / 60_000)}` },
  );
}

export async function cancelStripeSubscription(
  config: StripeRuntimeConfig,
  subscriptionId: string,
  immediately = false,
): Promise<Record<string, unknown>> {
  if (immediately) {
    return stripeRequest<Record<string, unknown>>(
      config,
      'DELETE',
      `/subscriptions/${encodeURIComponent(subscriptionId)}`,
      undefined,
      { idempotencyKey: `threadglass-cancel-now-${subscriptionId}` },
    );
  }
  return stripeRequest<Record<string, unknown>>(
    config,
    'POST',
    `/subscriptions/${encodeURIComponent(subscriptionId)}`,
    { cancel_at_period_end: true },
  );
}

export async function resumeStripeSubscription(
  config: StripeRuntimeConfig,
  subscriptionId: string,
): Promise<Record<string, unknown>> {
  return stripeRequest<Record<string, unknown>>(
    config,
    'POST',
    `/subscriptions/${encodeURIComponent(subscriptionId)}`,
    { cancel_at_period_end: false },
  );
}

// --- Billing state and webhook processor ------------------------------------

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
): Promise<{
  tenant: Record<string, unknown> | null;
  billing: TenantBillingState;
}> {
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

async function updateTenantPlan(
  db: Firestore,
  tenantId: string,
  plan: TenantPlan,
): Promise<void> {
  await db.collection('tenants').doc(tenantId).set(
    { plan, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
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
  const record: BillingEventRecord = {
    id,
    tenantId: input.tenantId,
    type: input.type,
    source: input.source,
    actorUid: input.actorUid ?? null,
    providerEventId: input.providerEventId ?? null,
    summary: input.summary.slice(0, 1000),
    data: input.data ?? {},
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
): Promise<NormalizedInvoice[]> {
  const snap = await db
    .collection('tenants')
    .doc(tenantId)
    .collection('invoices')
    .orderBy('createdAt', 'desc')
    .limit(25)
    .get()
    .catch(() => null);
  if (!snap) return [];
  return snap.docs.map((docSnap) => docSnap.data() as unknown as NormalizedInvoice);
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
    .limit(30)
    .get()
    .catch(() => null);
  if (!snap) return [];
  return snap.docs.map((docSnap) => docSnap.data() as unknown as BillingEventRecord);
}

async function writeStripeEventState(
  db: Firestore,
  eventId: string,
  patch: Record<string, unknown>,
): Promise<void> {
  await db.collection('stripeEvents').doc(eventId).set(
    { ...patch, updatedAt: FieldValue.serverTimestamp() },
    { merge: true },
  );
}

function stringField(obj: Record<string, unknown>, key: string): string | null {
  const value = obj[key];
  if (typeof value === 'string' && value.trim()) return value.trim();
  if (value && typeof value === 'object') {
    const id = (value as { id?: unknown }).id;
    if (typeof id === 'string' && id.trim()) return id.trim();
  }
  return null;
}

function metadataTenantId(obj: Record<string, unknown>): string | null {
  const metadata = obj.metadata && typeof obj.metadata === 'object'
    ? (obj.metadata as Record<string, unknown>)
    : null;
  const direct = metadata && typeof metadata.tenantId === 'string' ? metadata.tenantId : null;
  if (direct) return direct;
  const clientRef = typeof obj.client_reference_id === 'string' ? obj.client_reference_id : null;
  if (clientRef) return clientRef;
  const subscriptionDetails = obj.subscription_details as Record<string, unknown> | undefined;
  const nested = subscriptionDetails?.metadata as Record<string, unknown> | undefined;
  if (nested && typeof nested.tenantId === 'string') return nested.tenantId;
  const parent = obj.parent as { subscription_details?: { metadata?: Record<string, unknown> } } | undefined;
  const parentTenant = parent?.subscription_details?.metadata?.tenantId;
  return typeof parentTenant === 'string' ? parentTenant : null;
}

async function resolveTenantForEvent(
  db: Firestore,
  event: StripeEventEnvelope,
): Promise<string | null> {
  const obj = event.data.object;
  const direct = metadataTenantId(obj);
  if (direct && /^[a-zA-Z0-9_-]{1,128}$/.test(direct)) return direct;
  const customerId =
    stringField(obj, 'customer') ??
    (event.type.startsWith('customer.') ? stringField(obj, 'id') : null);
  if (customerId) {
    const snap = await db.collection('billingCustomers').doc(customerId).get();
    const tenantId = snap.exists ? snap.data()?.tenantId : null;
    if (typeof tenantId === 'string' && tenantId) return tenantId;
  }
  const subscriptionId = stringField(obj, 'subscription');
  if (subscriptionId) {
    const snap = await db.collection('billingSubscriptions').doc(subscriptionId).get();
    const tenantId = snap.exists ? snap.data()?.tenantId : null;
    if (typeof tenantId === 'string' && tenantId) return tenantId;
  }
  const chargeId = stringField(obj, 'charge');
  if (chargeId) {
    const snap = await db.collection('billingCharges').doc(chargeId).get();
    const tenantId = snap.exists ? snap.data()?.tenantId : null;
    if (typeof tenantId === 'string' && tenantId) return tenantId;
  }
  const invoiceId = stringField(obj, 'invoice');
  if (invoiceId) {
    const snap = await db.collection('billingInvoices').doc(invoiceId).get();
    const tenantId = snap.exists ? snap.data()?.tenantId : null;
    if (typeof tenantId === 'string' && tenantId) return tenantId;
  }
  return null;
}

function invoiceAmountFromEvent(obj: Record<string, unknown>): number {
  if (typeof obj.amount_paid === 'number' && obj.amount_paid > 0) return obj.amount_paid;
  if (typeof obj.amount_due === 'number') return obj.amount_due;
  if (typeof obj.amount === 'number') return obj.amount;
  return 0;
}

function mapSubscriptionEventTypes(
  eventType: string,
  normalized: NormalizedSubscription,
  previous: TenantBillingState,
): BillingEventType[] {
  if (eventType === 'customer.subscription.created') {
    const events: BillingEventType[] = ['subscription.created'];
    if (normalized.status === 'active') events.push('subscription.activated');
    return events;
  }
  if (eventType === 'customer.subscription.deleted') {
    return ['subscription.canceled', 'subscription.deleted'];
  }
  if (eventType === 'customer.subscription.paused') return ['subscription.paused'];
  if (eventType === 'customer.subscription.resumed') return ['subscription.resumed_from_pause'];
  if (eventType === 'customer.subscription.trial_will_end') return ['subscription.trial_will_end'];
  const events: BillingEventType[] = ['subscription.updated'];
  if (normalized.status === 'paused' && previous.status !== 'paused') events.push('subscription.paused');
  if (previous.status === 'paused' && (normalized.status === 'active' || normalized.status === 'trialing')) {
    events.push('subscription.resumed_from_pause');
  }
  if (!previous.cancelAtPeriodEnd && normalized.cancelAtPeriodEnd) {
    events.push('subscription.cancel_scheduled');
  }
  if (previous.cancelAtPeriodEnd && !normalized.cancelAtPeriodEnd) {
    events.push('subscription.resumed');
  }
  if (previous.status !== 'active' && normalized.status === 'active') {
    events.push('subscription.activated');
  }
  return events;
}

async function upsertInvoiceRecord(
  db: Firestore,
  tenantId: string,
  invoice: NormalizedInvoice,
): Promise<void> {
  if (!invoice.invoiceId) return;
  await Promise.all([
    db
      .collection('tenants')
      .doc(tenantId)
      .collection('invoices')
      .doc(invoice.invoiceId)
      .set(
        { ...invoice, tenantId, updatedAt: new Date().toISOString() },
        { merge: true },
      ),
    db.collection('billingInvoices').doc(invoice.invoiceId).set(
      {
        invoiceId: invoice.invoiceId,
        tenantId,
        customerId: invoice.customerId,
        subscriptionId: invoice.subscriptionId,
        updatedAt: FieldValue.serverTimestamp(),
      },
      { merge: true },
    ),
  ]);
}

async function applyStripeEvent(
  db: Firestore,
  event: StripeEventEnvelope,
  tenantId: string,
): Promise<{ outcome: string; ledgerTypes: BillingEventType[]; summary: string }> {
  const obj = event.data.object;
  const previous = await getTenantBillingState(db, tenantId);
  const nowIso = new Date().toISOString();
  const ledger: Array<{ type: BillingEventType; summary?: string; data?: Record<string, unknown> }> = [];
  let outcome = 'processed';
  let emailSummary: string | null = null;

  const recordLedger = (
    type: BillingEventType,
    data: Record<string, unknown> = {},
    summary?: string,
  ): void => {
    ledger.push({
      type,
      data,
      summary: summary ?? summarizeBillingEventData(type, data),
    });
  };

  switch (event.type) {
    case 'checkout.session.completed':
    case 'checkout.session.async_payment_succeeded': {
      const customerId = stringField(obj, 'customer');
      const subscriptionId = stringField(obj, 'subscription');
      const metadata = (obj.metadata && typeof obj.metadata === 'object'
        ? (obj.metadata as Record<string, unknown>)
        : {});
      const plan: TenantPlan | null =
        metadata.plan === 'foundation' || metadata.plan === 'professional' || metadata.plan === 'enterprise'
          ? metadata.plan
          : null;
      const interval: BillingInterval | null =
        metadata.interval === 'month' || metadata.interval === 'year' ? metadata.interval : null;
      const customerDetails = (obj.customer_details ?? {}) as Record<string, unknown>;
      const email = typeof customerDetails.email === 'string' ? customerDetails.email : null;
      if (customerId) {
        await db.collection('billingCustomers').doc(customerId).set(
          { customerId, tenantId, updatedAt: FieldValue.serverTimestamp() },
          { merge: true },
        );
      }
      if (subscriptionId) {
        await db.collection('billingSubscriptions').doc(subscriptionId).set(
          { subscriptionId, tenantId, updatedAt: FieldValue.serverTimestamp() },
          { merge: true },
        );
      }
      const nextPlan = plan ?? previous.plan;
      await updateTenantBillingState(db, tenantId, {
        provider: 'stripe',
        status: previous.status === 'none' ? 'active' : previous.status,
        plan: nextPlan,
        interval: interval ?? previous.interval,
        stripeCustomerId: customerId ?? previous.stripeCustomerId,
        stripeSubscriptionId: subscriptionId ?? previous.stripeSubscriptionId,
        billingEmail: email ?? previous.billingEmail,
      });
      if (plan && plan !== previous.plan) {
        await updateTenantPlan(db, tenantId, plan);
      }
      recordLedger('checkout.session.completed', {
        plan: nextPlan,
        interval: interval ?? previous.interval ?? undefined,
        amountCents: typeof obj.amount_total === 'number' ? obj.amount_total : undefined,
      });
      break;
    }
    case 'checkout.session.expired':
      recordLedger('checkout.session.expired');
      break;
    case 'customer.subscription.created':
    case 'customer.subscription.updated':
    case 'customer.subscription.deleted':
    case 'customer.subscription.paused':
    case 'customer.subscription.resumed':
    case 'customer.subscription.trial_will_end': {
      const normalized = normalizeStripeSubscription(obj);
      const isTrialWillEnd = event.type === 'customer.subscription.trial_will_end';
      const isDeleted = event.type === 'customer.subscription.deleted';
      const nextPlan = normalized.plan ?? previous.plan;
      const nextInterval = normalized.interval ?? previous.interval;
      const customerId = normalized.stripeCustomerId;
      const subscriptionId = normalized.stripeSubscriptionId;
      if (customerId) {
        await db.collection('billingCustomers').doc(customerId).set(
          { customerId, tenantId, updatedAt: FieldValue.serverTimestamp() },
          { merge: true },
        );
      }
      if (subscriptionId) {
        await db.collection('billingSubscriptions').doc(subscriptionId).set(
          { subscriptionId, tenantId, updatedAt: FieldValue.serverTimestamp() },
          { merge: true },
        );
      }
      if (isTrialWillEnd) {
        await updateTenantBillingState(db, tenantId, {
          provider: 'stripe',
          plan: nextPlan,
          interval: nextInterval,
          trialEndsAt: normalized.trialEndsAt ?? previous.trialEndsAt,
          stripeSubscriptionId: subscriptionId ?? previous.stripeSubscriptionId,
          stripeCustomerId: customerId ?? previous.stripeCustomerId,
        });
        recordLedger('subscription.trial_will_end', {
          plan: nextPlan,
          trialEndsAt: normalized.trialEndsAt ?? undefined,
        });
        emailSummary = `THREADGLASS trial for workspace ${tenantId} (${nextPlan}) ends ${normalized.trialEndsAt ?? 'soon'}.`;
        break;
      }
      const status: BillingStatus = isDeleted
        ? 'canceled'
        : event.type === 'customer.subscription.paused'
          ? 'paused'
          : normalized.status;
      const patch: Partial<TenantBillingState> = {
        provider: 'stripe',
        status,
        plan: isDeleted ? 'foundation' : nextPlan,
        interval: nextInterval,
        stripeCustomerId: customerId ?? previous.stripeCustomerId,
        stripeSubscriptionId: subscriptionId ?? previous.stripeSubscriptionId,
        priceId: normalized.priceId ?? previous.priceId,
        currentPeriodStart: normalized.currentPeriodStart ?? previous.currentPeriodStart,
        currentPeriodEnd: normalized.currentPeriodEnd ?? previous.currentPeriodEnd,
        cancelAtPeriodEnd: isDeleted ? false : normalized.cancelAtPeriodEnd,
        canceledAt: normalized.canceledAt ?? (isDeleted ? nowIso : previous.canceledAt),
        trialEndsAt: normalized.trialEndsAt ?? previous.trialEndsAt,
      };
      await updateTenantBillingState(db, tenantId, patch);
      if (isDeleted) {
        if (nextPlan !== 'foundation') {
          await updateTenantPlan(db, tenantId, 'foundation');
          recordLedger('plan.downgraded', { from: nextPlan, to: 'foundation' });
        }
      } else if (normalized.plan && normalized.plan !== previous.plan) {
        await updateTenantPlan(db, tenantId, normalized.plan);
        recordLedger('plan.changed', { from: previous.plan, to: normalized.plan });
      }
      for (const type of mapSubscriptionEventTypes(event.type, { ...normalized, status }, previous)) {
        recordLedger(type, {
          plan: type === 'subscription.canceled' || type === 'subscription.deleted' ? previous.plan : nextPlan,
          interval: nextInterval ?? undefined,
          status,
          currentPeriodEnd: patch.currentPeriodEnd ?? undefined,
        });
      }
      if (isDeleted) {
        emailSummary = `THREADGLASS subscription for workspace ${tenantId} was canceled and reverted to Foundation.`;
      }
      break;
    }
    case 'invoice.created':
    case 'invoice.finalized':
    case 'invoice.paid':
    case 'invoice.payment_succeeded':
    case 'invoice.payment_failed':
    case 'invoice.payment_action_required':
    case 'invoice.voided':
    case 'invoice.marked_uncollectible':
    case 'invoice.upcoming': {
      const invoice = normalizeStripeInvoice(obj);
      await upsertInvoiceRecord(db, tenantId, invoice);
      const customerId = invoice.customerId ?? stringField(obj, 'customer');
      const subscriptionId = invoice.subscriptionId ?? stringField(obj, 'subscription');
      const invoicePatch: Partial<TenantBillingState> = {};
      if (customerId) invoicePatch.stripeCustomerId = customerId;
      if (subscriptionId) invoicePatch.stripeSubscriptionId = subscriptionId;
      if (invoice.invoiceId) invoicePatch.lastInvoiceId = invoice.invoiceId;
      if (invoice.customerEmail) invoicePatch.billingEmail = invoice.customerEmail;
      const amount = invoice.amountPaid || invoice.amountDue;
      if (event.type === 'invoice.paid' || event.type === 'invoice.payment_succeeded') {
        invoicePatch.lastPaymentStatus = 'paid';
        invoicePatch.status = previous.status === 'trialing' ? 'trialing' : 'active';
        invoicePatch.graceUntil = null;
        if (customerId) {
          await db.collection('billingCustomers').doc(customerId).set(
            { customerId, tenantId, updatedAt: FieldValue.serverTimestamp() },
            { merge: true },
          );
        }
        if (subscriptionId) {
          await db.collection('billingSubscriptions').doc(subscriptionId).set(
            { subscriptionId, tenantId, updatedAt: FieldValue.serverTimestamp() },
            { merge: true },
          );
        }
        if (previous.status !== 'active' && previous.status !== 'trialing') {
          await updateTenantPlan(db, tenantId, previous.plan);
        }
        recordLedger(
          event.type === 'invoice.payment_succeeded' ? 'invoice.payment_succeeded' : 'invoice.paid',
          { invoiceId: invoice.invoiceId, amountCents: amount, status: invoice.status },
        );
        emailSummary = `THREADGLASS invoice ${invoice.number ?? invoice.invoiceId} paid for workspace ${tenantId}: ${amount} cents.`;
      } else if (event.type === 'invoice.payment_failed') {
        invoicePatch.lastPaymentStatus = 'failed';
        invoicePatch.status = 'past_due';
        invoicePatch.graceUntil = new Date(Date.now() + 7 * 86400_000).toISOString();
        recordLedger('invoice.payment_failed', {
          invoiceId: invoice.invoiceId,
          amountCents: amount,
          attemptCount: invoice.attemptCount,
        });
        emailSummary = `THREADGLASS invoice ${invoice.number ?? invoice.invoiceId} payment failed for workspace ${tenantId} (${amount} cents). Update payment details.`;
      } else if (event.type === 'invoice.payment_action_required') {
        invoicePatch.lastPaymentStatus = 'action_required';
        invoicePatch.status = 'past_due';
        recordLedger('invoice.payment_action_required', {
          invoiceId: invoice.invoiceId,
          amountCents: amount,
        });
        emailSummary = `THREADGLASS invoice ${invoice.number ?? invoice.invoiceId} requires payment authentication for workspace ${tenantId}.`;
      } else {
        const ledgerType: BillingEventType =
          event.type === 'invoice.finalized'
            ? 'invoice.finalized'
            : event.type === 'invoice.voided'
              ? 'invoice.voided'
              : event.type === 'invoice.marked_uncollectible'
                ? 'invoice.marked_uncollectible'
                : event.type === 'invoice.upcoming'
                  ? 'invoice.upcoming'
                  : 'invoice.created';
        recordLedger(ledgerType, {
          invoiceId: invoice.invoiceId,
          amountCents: amount,
          status: invoice.status,
        });
      }
      if (Object.keys(invoicePatch).length > 0) {
        await updateTenantBillingState(db, tenantId, invoicePatch);
      }
      break;
    }
    case 'payment_method.attached':
    case 'payment_method.updated':
    case 'payment_method.detached': {
      if (event.type === 'payment_method.detached') {
        await updateTenantBillingState(db, tenantId, { paymentMethod: null });
        recordLedger('payment_method.detached');
      } else {
        const method = normalizePaymentMethod(obj);
        if (method) {
          await updateTenantBillingState(db, tenantId, { paymentMethod: method });
        }
        recordLedger(event.type === 'payment_method.attached' ? 'payment_method.attached' : 'payment_method.updated', {
          brand: method?.brand,
          last4: method?.last4,
        });
      }
      break;
    }
    case 'customer.updated': {
      const email = typeof obj.email === 'string' ? obj.email : null;
      if (email) await updateTenantBillingState(db, tenantId, { billingEmail: email });
      recordLedger('customer.updated', { hasEmail: Boolean(email) });
      break;
    }
    case 'customer.deleted': {
      await updateTenantBillingState(db, tenantId, {
        status: 'canceled',
        canceledAt: nowIso,
        cancelAtPeriodEnd: false,
      });
      recordLedger('customer.deleted');
      break;
    }
    case 'charge.succeeded': {
      const chargeId = stringField(obj, 'id');
      if (chargeId) {
        await db.collection('billingCharges').doc(chargeId).set(
          {
            chargeId,
            tenantId,
            customerId: stringField(obj, 'customer'),
            amountCents: typeof obj.amount === 'number' ? obj.amount : null,
            updatedAt: FieldValue.serverTimestamp(),
          },
          { merge: true },
        );
      }
      recordLedger('charge.succeeded', {
        chargeId: chargeId ?? undefined,
        amountCents: typeof obj.amount === 'number' ? obj.amount : undefined,
      });
      break;
    }
    case 'charge.refunded':
    case 'refund.created': {
      recordLedger('refund.created', {
        amountCents: typeof obj.amount === 'number' ? obj.amount : invoiceAmountFromEvent(obj),
        chargeId: stringField(obj, 'charge') ?? stringField(obj, 'id') ?? undefined,
      });
      break;
    }
    case 'charge.dispute.created':
    case 'charge.dispute.closed': {
      recordLedger(event.type === 'charge.dispute.created' ? 'dispute.created' : 'dispute.closed', {
        amountCents: typeof obj.amount === 'number' ? obj.amount : undefined,
        status: typeof obj.status === 'string' ? obj.status : undefined,
      });
      if (event.type === 'charge.dispute.created') {
        emailSummary = `THREADGLASS payment dispute opened for workspace ${tenantId}.`;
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
      source: 'stripe',
      providerEventId: event.id,
      summary: entry.summary ?? summarizeBillingEventData(entry.type, entry.data),
      data: { stripeEventType: event.type, ...entry.data },
    });
  }
  if (emailSummary) {
    emailNotifier.enqueue('billing_event', emailSummary);
  }
  return {
    outcome,
    ledgerTypes: ledger.map((entry) => entry.type),
    summary: ledger[0]?.summary ?? `${event.type} processed`,
  };
}

const KNOWN_STRIPE_EVENT_TYPES: Record<string, true> = {
  'checkout.session.completed': true,
  'checkout.session.async_payment_succeeded': true,
  'checkout.session.expired': true,
  'customer.subscription.created': true,
  'customer.subscription.updated': true,
  'customer.subscription.deleted': true,
  'customer.subscription.paused': true,
  'customer.subscription.resumed': true,
  'customer.subscription.trial_will_end': true,
  'invoice.created': true,
  'invoice.finalized': true,
  'invoice.paid': true,
  'invoice.payment_succeeded': true,
  'invoice.payment_failed': true,
  'invoice.payment_action_required': true,
  'invoice.voided': true,
  'invoice.marked_uncollectible': true,
  'invoice.upcoming': true,
  'payment_method.attached': true,
  'payment_method.updated': true,
  'payment_method.detached': true,
  'customer.updated': true,
  'customer.deleted': true,
  'charge.succeeded': true,
  'charge.refunded': true,
  'refund.created': true,
  'charge.dispute.created': true,
  'charge.dispute.closed': true,
};

export interface StripeProcessResult {
  received: boolean;
  duplicate: boolean;
  tenantId: string | null;
  outcome: string;
  ledgerTypes: BillingEventType[];
}

export async function processStripeEvent(
  db: Firestore,
  event: StripeEventEnvelope,
): Promise<StripeProcessResult> {
  const eventRef = db.collection('stripeEvents').doc(event.id);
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
        type: event.type,
        status: 'processing',
        providerCreatedAt: typeof event.created === 'number' ? new Date(event.created * 1000).toISOString() : null,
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
    if (!Object.prototype.hasOwnProperty.call(KNOWN_STRIPE_EVENT_TYPES, event.type)) {
      await writeStripeEventState(db, event.id, {
        status: 'ignored',
        outcome: 'ignored',
      });
      return { received: true, duplicate: false, tenantId: null, outcome: 'ignored', ledgerTypes: [] };
    }
    const tenantId = await resolveTenantForEvent(db, event);
    if (!tenantId) {
      await writeStripeEventState(db, event.id, {
        status: 'unresolved',
        outcome: 'tenant_not_found',
      });
      return { received: true, duplicate: false, tenantId: null, outcome: 'tenant_not_found', ledgerTypes: [] };
    }
    const applied = await applyStripeEvent(db, event, tenantId);
    await writeStripeEventState(db, event.id, {
      status: applied.outcome === 'ignored' ? 'ignored' : 'processed',
      tenantId,
      outcome: applied.outcome,
      ledgerTypes: applied.ledgerTypes,
      summary: applied.summary,
    });
    return {
      received: true,
      duplicate: false,
      tenantId,
      outcome: applied.outcome,
      ledgerTypes: applied.ledgerTypes,
    };
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    await writeStripeEventState(db, event.id, {
      status: 'failed',
      lastError: message.slice(0, 300),
    }).catch(() => undefined);
    throw error;
  }
}

export function mapStripeStatusForClient(status: unknown): BillingStatus {
  return mapStripeSubscriptionStatus(status);
}
