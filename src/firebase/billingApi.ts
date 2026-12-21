import { auth } from './client';
import type {
  BillingEventRecord,
  BillingInterval,
  NormalizedInvoice,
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
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (requireAuth) {
    const currentUser = auth?.currentUser;
    if (!currentUser) throw Object.assign(new Error('Sign-in is required to manage billing.'), { status: 401, code: 'auth_required' });
    headers.Authorization = `Bearer ${await currentUser.getIdToken()}`;
  }
  const response = await fetch(path, { ...options, headers });
  const data = (await response.json().catch(() => ({}))) as T & {
    error?: string;
    code?: string;
    details?: unknown;
  };
  if (!response.ok) {
    const detail = Array.isArray(data.details)
      ? data.details.map(String).join('; ')
      : '';
    throw Object.assign(
      new Error(detail || data.error || `Billing request failed (${response.status}).`),
      { status: response.status, code: data.code },
    );
  }
  return data;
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
  stripe: {
    configured: boolean;
    webhookConfigured: boolean;
  };
  invoices: NormalizedInvoice[];
  events: BillingEventRecord[];
}

export interface BillingPlansResponse {
  currency: string;
  plans: Array<Record<string, unknown>>;
  provider: {
    configured: boolean;
    webhookConfigured: boolean;
  };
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
  email?: string;
}): Promise<
  | { mode: 'checkout'; sessionId: string; url: string }
  | { mode: 'updated'; subscriptionId: string }
> {
  return billingRequest('/api/v1/billing/checkout', {
    method: 'POST',
    body: JSON.stringify(params),
  });
}

export async function openBillingPortal(tenantId: string): Promise<{ url: string }> {
  return billingRequest('/api/v1/billing/portal', {
    method: 'POST',
    body: JSON.stringify({ tenantId }),
  });
}

export async function changeBillingPlan(params: {
  tenantId: string;
  plan: Exclude<TenantPlan, 'foundation'>;
  interval: BillingInterval;
}): Promise<{ changed: boolean; subscriptionId: string; pendingWebhookSync: boolean }> {
  return billingRequest('/api/v1/billing/subscription/change', {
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

export async function getBillingInvoices(tenantId: string): Promise<NormalizedInvoice[]> {
  const data = await billingRequest<{ invoices: NormalizedInvoice[] }>(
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
