/**
 * Canonical commercial plan catalog and workspace entitlements.
 *
 * This is the single source of truth for pricing, quotas, feature gates and
 * customer-facing plan copy. The billing catalog, landing page, Setup Wizard,
 * Administration view and server-side limit checks all read from here.
 *
 * Plans are assigned server-side: new cloud workspaces always start on
 * Foundation; upgrades happen through Paystack billing or platform-admin plan
 * endpoints. Keep this pure module importable from both browser and server.ts.
 */
export type TenantPlan = 'foundation' | 'professional' | 'enterprise';

export interface PlanEntitlements {
  id: TenantPlan;
  label: string;
  badge: string;
  description: string;
  priceMonthlyCents: number;
  priceAnnualCents: number;
  trialDays: number;
  maxIdentities: number;
  maxPathSpecRules: number;
  maxTenants: number;
  maxMembers: number;
  maxRetentionDays: number;
  aiAnalyst: boolean;
  counterfactualLab: boolean;
  remediationStudio: boolean;
  evidenceVault: boolean;
  multiWorkspaceCloud: boolean;
  ssoScim: boolean;
  prioritySupport: boolean;
  features: string[];
}

export const PLAN_ENTITLEMENTS: Record<TenantPlan, PlanEntitlements> = {
  foundation: {
    id: 'foundation',
    label: 'Foundation',
    badge: 'Visibility',
    description:
      'Identity universe inventory, 2D Thread Map, exposure findings, core PathSpec testing and risk reporting.',
    priceMonthlyCents: 0,
    priceAnnualCents: 0,
    trialDays: 0,
    maxIdentities: 1000,
    maxPathSpecRules: 25,
    maxTenants: 1,
    maxMembers: 5,
    maxRetentionDays: 365,
    aiAnalyst: false,
    counterfactualLab: false,
    remediationStudio: false,
    evidenceVault: false,
    multiWorkspaceCloud: false,
    ssoScim: false,
    prioritySupport: false,
    features: [
      'Up to 1,000 identities & resources',
      '25 PathSpec invariants',
      '1 workspace · 5 members',
      'Identity inventory, 2D Thread Map & risk scoring',
      'JSON snapshot ingestion adapter',
      'CSV & executive risk reports',
    ],
  },
  professional: {
    id: 'professional',
    label: 'Professional',
    badge: 'Simulation & PathSpec',
    description:
      'Counterfactual Exposure Lab, Remediation Studio, evidence-chain audit and AI Security Analyst.',
    priceMonthlyCents: 49900,
    priceAnnualCents: 499000,
    trialDays: 14,
    maxIdentities: 5000,
    maxPathSpecRules: 250,
    maxTenants: 3,
    maxMembers: 25,
    maxRetentionDays: 365,
    aiAnalyst: true,
    counterfactualLab: true,
    remediationStudio: true,
    evidenceVault: true,
    multiWorkspaceCloud: true,
    ssoScim: false,
    prioritySupport: false,
    features: [
      'Up to 5,000 identities & resources',
      '250 PathSpec invariants',
      '3 workspaces · 25 members',
      'Counterfactual Exposure Lab & hop-by-hop playback',
      'Remediation Studio with CISO/Owner separation of duties',
      'Evidence Vault with hash-chained audit trail',
      'AI Security Analyst & MCP bridge analysis',
    ],
  },
  enterprise: {
    id: 'enterprise',
    label: 'Enterprise',
    badge: 'Governance & Assurance',
    description:
      'Multi-workspace scale, extended evidence retention and priority support across the full Professional capability set.',
    priceMonthlyCents: 249900,
    priceAnnualCents: 2499000,
    trialDays: 14,
    maxIdentities: 50000,
    maxPathSpecRules: 1000,
    maxTenants: 25,
    maxMembers: 250,
    maxRetentionDays: 730,
    aiAnalyst: true,
    counterfactualLab: true,
    remediationStudio: true,
    evidenceVault: true,
    multiWorkspaceCloud: true,
    ssoScim: true,
    prioritySupport: true,
    features: [
      'Up to 50,000 identities & resources',
      '1,000 PathSpec invariants',
      '25 workspaces · 250 members',
      'Everything in Professional',
      'Extended evidence retention up to 730 days',
      'Priority commercial support & onboarding',
    ],
  },
};

export const PLAN_ORDER: TenantPlan[] = ['foundation', 'professional', 'enterprise'];

export const DEFAULT_NEW_TENANT_PLAN: TenantPlan = 'foundation';

export function isTenantPlan(value: unknown): value is TenantPlan {
  return value === 'foundation' || value === 'professional' || value === 'enterprise';
}

export function getPlanEntitlements(value: unknown): PlanEntitlements {
  return PLAN_ENTITLEMENTS[isTenantPlan(value) ? value : DEFAULT_NEW_TENANT_PLAN];
}

/**
 * Multi-workspace cloud feature gate. Consumers: tenant-create / createOrganization
 * visibility and any surface that offers multi-workspace scale (README maps
 * "Multi-workspace cloud 3/25 workspaces"); maxTenants quota still applies on top.
 */
export function multiWorkspaceAllowed(plan: unknown): boolean {
  return getPlanEntitlements(plan).multiWorkspaceCloud;
}

export function getDefaultRetentionDays(plan: unknown): number {
  const entitlements = getPlanEntitlements(plan);
  return entitlements.maxRetentionDays;
}

export function formatPlanUsd(cents: number): string {
  if (cents <= 0) return '$0';
  const dollars = cents / 100;
  return `$${dollars.toLocaleString('en-US', { maximumFractionDigits: 0 })}`;
}
