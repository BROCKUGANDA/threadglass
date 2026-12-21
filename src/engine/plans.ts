/**
 * Commercial plan catalog and workspace entitlements.
 *
 * Plans are assigned server-side: new cloud workspaces always start on
 * Foundation; upgrades happen only through the platform-admin plan endpoint.
 * Keep this pure module importable from both the browser bundle and server.ts.
 */
export type TenantPlan = 'foundation' | 'professional' | 'enterprise';

export interface PlanEntitlements {
  id: TenantPlan;
  label: string;
  maxIdentities: number;
  maxPathSpecRules: number;
  maxTenants: number;
  maxMembers: number;
  aiAnalyst: boolean;
  counterfactualLab: boolean;
  multiWorkspaceCloud: boolean;
}

export const PLAN_ENTITLEMENTS: Record<TenantPlan, PlanEntitlements> = {
  foundation: {
    id: 'foundation',
    label: 'Foundation',
    maxIdentities: 1000,
    maxPathSpecRules: 25,
    maxTenants: 1,
    maxMembers: 5,
    aiAnalyst: false,
    counterfactualLab: true,
    multiWorkspaceCloud: true,
  },
  professional: {
    id: 'professional',
    label: 'Professional',
    maxIdentities: 5000,
    maxPathSpecRules: 250,
    maxTenants: 3,
    maxMembers: 25,
    aiAnalyst: true,
    counterfactualLab: true,
    multiWorkspaceCloud: true,
  },
  enterprise: {
    id: 'enterprise',
    label: 'Enterprise',
    maxIdentities: 50000,
    maxPathSpecRules: 1000,
    maxTenants: 25,
    maxMembers: 250,
    aiAnalyst: true,
    counterfactualLab: true,
    multiWorkspaceCloud: true,
  },
};

export const DEFAULT_NEW_TENANT_PLAN: TenantPlan = 'foundation';

export function isTenantPlan(value: unknown): value is TenantPlan {
  return value === 'foundation' || value === 'professional' || value === 'enterprise';
}

export function getPlanEntitlements(value: unknown): PlanEntitlements {
  return PLAN_ENTITLEMENTS[isTenantPlan(value) ? value : DEFAULT_NEW_TENANT_PLAN];
}
