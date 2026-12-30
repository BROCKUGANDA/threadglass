import React from 'react';
import { ArrowRight, Lock, ShieldCheck } from 'lucide-react';
import {
  PLAN_ENTITLEMENTS,
  PLAN_ORDER,
  getPlanEntitlements,
  type TenantPlan,
} from '../engine/plans';

interface PlanFeatureGateProps {
  feature: 'counterfactualLab' | 'remediationStudio' | 'evidenceVault';
  plan: TenantPlan;
  onUpgrade: () => void;
}

const FEATURE_COPY: Record<PlanFeatureGateProps['feature'], { title: string; description: string }> = {
  counterfactualLab: {
    title: 'Counterfactual Exposure Lab',
    description:
      'Simulate compromise blast radius hop by hop, test severing edges, and replay mitigated access without touching production IAM.',
  },
  remediationStudio: {
    title: 'Remediation Studio',
    description:
      'Draft, simulate, approve and verify least-privilege remediations with CISO/Owner separation of duties and rollback contracts.',
  },
  evidenceVault: {
    title: 'Evidence Vault',
    description:
      'Inspect hash-chained evidence and audit records for every evaluation, simulation and remediation transition.',
  },
};

export const PlanFeatureGate: React.FC<PlanFeatureGateProps> = ({ feature, plan, onUpgrade }) => {
  const current = getPlanEntitlements(plan);
  const copy = FEATURE_COPY[feature];
  const requiredTier = PLAN_ORDER.find(
    (tier) => tier !== 'foundation' && PLAN_ENTITLEMENTS[tier][feature] === true,
  );
  const requiredPlan = requiredTier ? PLAN_ENTITLEMENTS[requiredTier] : PLAN_ENTITLEMENTS.professional;

  return (
    <div className="max-w-2xl mx-auto rounded-2xl border border-[#293638] bg-[#11191B] p-8 space-y-5">
      <div className="inline-flex items-center gap-2 rounded-md border border-[#E99A65]/50 bg-[#E99A65]/10 px-3 py-1 text-[11px] font-mono uppercase tracking-wider text-[#E99A65]">
        <Lock className="w-3.5 h-3.5" />
        {requiredPlan.label} feature
      </div>
      <div className="space-y-2">
        <h2 className="text-2xl font-display font-semibold text-[#E9E7DF]">{copy.title}</h2>
        <p className="text-sm text-[#A3B1AC] leading-relaxed">{copy.description}</p>
      </div>
      <div className="rounded-xl border border-[#293638] bg-[#0B1012] p-4 text-xs text-[#A3B1AC] space-y-1.5">
        <div>
          Your workspace is on <span className="text-[#E9E7DF] font-semibold">{current.label}</span>.
        </div>
        <div>
          {requiredPlan.label} unlocks this module plus AI Security Analyst, Counterfactual Exposure Lab,
          Remediation Studio, Evidence Vault and higher workspace limits:
          up to {requiredPlan.maxIdentities.toLocaleString()} identities, {requiredPlan.maxPathSpecRules} PathSpec
          invariants, {requiredPlan.maxMembers} members and {requiredPlan.maxTenants} workspaces.
        </div>
      </div>
      <button
        type="button"
        onClick={onUpgrade}
        className="inline-flex items-center gap-2 rounded-md bg-[#E99A65] px-4 py-2.5 text-xs font-semibold text-[#0B1012] hover:bg-[#e58a4d] transition-colors"
      >
        <ShieldCheck className="w-4 h-4" />
        View plans & upgrade
        <ArrowRight className="w-3.5 h-3.5" />
      </button>
    </div>
  );
};
