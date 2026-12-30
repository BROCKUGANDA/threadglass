import { apiRequest } from './apiClient';
import type {
  BillingEventRecord,
  BillingInterval,
  NormalizedPaystackInvoice,
  PaystackCurrency,
  PlanUsageEvaluation,
  PlanUsageSnapshot,
  TenantBillingState,
} from '../engine/billing';
import type { TenantPlan } from '../engine/plans';
import type { PlanEntitlements } from '../engine/plans';

async function billingRequest<T>(
  path: string,
  options: RequestInit = {},
  requireAuth = true,
): Promise<T> {
  void requireAuth;
  let body: unknown;
  if (typeof options.body === 'string') {
    try {
      body = JSON.parse(options.body);
    } catch {
      body = options.body;
    }
  }
  return apiRequest<T>(path, {
    method: options.method ?? 'GET',
    body,
    headers: (options.headers as Record<string, string> | undefined) ?? undefined,
    timeoutMs: 30_000,
  });
}

export interface BillingSummaryResponse {
  tenantId: string;
  tenantName: string;
  storedPlan: TenantPlan;
  plan: TenantPlan;
  entitlements: PlanEntitlements;
  billing: TenantBillingState;
  usage: PlanUsageSnapshot;
  evaluation: PlanUsageEvaluation;
  canManageBilling: boolean;
  trialAvailable: boolean;
  trialDays: number;
  paystack: {
    configured: boolean;
    mode: 'live' | 'test' | 'unconfigured';
    webhookConfigured: boolean;
    publicKey: string | null;
  };
  currencies: Array<{ code: PaystackCurrency; symbol: string; label: string; rateFromUsd: number; minorFactor: number }>;
  invoices: NormalizedPaystackInvoice[];
  events: BillingEventRecord[];
}

export interface BillingPlansResponse {
  currency: string;
  currencies: Array<{ code: PaystackCurrency; symbol: string; label: string; rateFromUsd: number; minorFactor: number }>;
  plans: Array<Record<string, unknown>>;
  provider: {
    name: 'paystack';
    configured: boolean;
    mode: 'live' | 'test' | 'unconfigured';
    webhookConfigured: boolean;
    publicKey: string | null;
  };
}

export interface PaystackCheckoutResponse {
  mode: 'checkout' | 'renewal' | 'change';
  provider: 'paystack';
  reference: string;
  url: string;
  amountMinor: number;
  currency: PaystackCurrency;
  kind: 'checkout' | 'renewal' | 'change';
  changed?: boolean;
}

export async function getBillingSummary(tenantId: string): Promise<BillingSummaryResponse> {
  return billingRequest<BillingSummaryResponse>(
    `/api/v1/billing/summary?tenantId=${encodeURIComponent(tenantId)}`,
  );
}

export async function getBillingPlans(): Promise<BillingPlansResponse> {
  return billingRequest<BillingPlansResponse>('/api/v1/billing/plans', {}, false);
}

export async function reportBillingUsage(
  tenantId: string,
  usage: Partial<PlanUsageSnapshot>,
): Promise<{ tenantId: string; usage: PlanUsageSnapshot; evaluation: PlanUsageEvaluation }> {
  return billingRequest(`/api/v1/billing/usage`, {
    method: 'POST',
    body: JSON.stringify({ tenantId, ...usage }),
  });
}

export async function createBillingCheckout(params: {
  tenantId: string;
  plan: Exclude<TenantPlan, 'foundation'>;
  interval: BillingInterval;
  currency?: PaystackCurrency;
  email?: string;
}): Promise<PaystackCheckoutResponse> {
  return billingRequest('/api/v1/billing/checkout', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function changeBillingPlan(params: {
  tenantId: string;
  plan: Exclude<TenantPlan, 'foundation'>;
  interval: BillingInterval;
  currency?: PaystackCurrency;
}): Promise<PaystackCheckoutResponse> {
  return billingRequest('/api/v1/billing/subscription/change', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function startBillingTrial(params: {
  tenantId: string;
  plan: Exclude<TenantPlan, 'foundation'>;
  interval: BillingInterval;
}): Promise<{ started: boolean; plan: TenantPlan; interval: BillingInterval; trialEndsAt: string }> {
  return billingRequest('/api/v1/billing/trial', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function verifyBillingPayment(params: {
  tenantId: string;
  reference: string;
}): Promise<{
  status: string;
  activated: boolean;
  alreadyProcessed?: boolean;
  plan?: TenantPlan;
  reason?: string;
}> {
  return billingRequest('/api/v1/billing/verify', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function cancelBillingSubscription(
  tenantId: string,
  immediately = false,
): Promise<{ canceled: boolean; immediately: boolean; cancelAtPeriodEnd: boolean }> {
  return billingRequest('/api/v1/billing/subscription/cancel', {
    method: 'POST',
    body: JSON.stringify({ tenantId, immediately }),
  });
}

export async function resumeBillingSubscription(tenantId: string): Promise<{ resumed: boolean }> {
  return billingRequest('/api/v1/billing/subscription/resume', {
    method: 'POST',
    body: JSON.stringify({ tenantId }),
  });
}

export async function getBillingInvoices(tenantId: string): Promise<NormalizedPaystackInvoice[]> {
  const data = await billingRequest<{ invoices: NormalizedPaystackInvoice[] }>(
    `/api/v1/billing/invoices?tenantId=${encodeURIComponent(tenantId)}`,
  );
  return data.invoices ?? [];
}

export async function getBillingEvents(tenantId: string): Promise<BillingEventRecord[]> {
  const data = await billingRequest<{ events: BillingEventRecord[] }>(
    `/api/v1/billing/events?tenantId=${encodeURIComponent(tenantId)}`,
  );
  return data.events ?? [];
}
