import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Play,
  RotateCcw,
  ShieldCheck,
  UserCheck,
} from 'lucide-react';
import { OPERATOR_PERSONAS, useWorkspace } from '../context/WorkspaceContext';
import { canApproveRemediation } from '../engine/security';
import { OutcomeLabel } from '../components/ui';

const LIFECYCLE_STEPS = [
  'DISCOVER',
  'ANALYZE',
  'PROPOSE',
  'SIMULATE',
  'REVIEW',
  'APPROVE',
  'APPLY',
  'VERIFY',
];

export const RemediationStudioView: React.FC = () => {
  const {
    remediations,
    selectedRemediationId,
    setSelectedRemediationId,
    activeOperator,
    setActiveOperatorById,
    simulateRemediation,
    approveRemediation,
    applyRemediationSim,
    rollbackRemediation,
    latestResults,
  } = useWorkspace();

  const activePlan = useMemo(
    () =>
      remediations.find((r) => r.id === selectedRemediationId) ??
      remediations[0],
    [remediations, selectedRemediationId],
  );

  const [actionBusy, setActionBusy] = useState(false);
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  const runAction = async (action: () => Promise<unknown>): Promise<void> => {
    if (actionBusy) return;
    setActionBusy(true);
    try {
      await action();
    } finally {
      if (mountedRef.current) setActionBusy(false);
    }
  };

  const approvalCheck = activePlan
    ? canApproveRemediation(
        activeOperator.id,
        activeOperator.role,
        activePlan.proposedBy,
      )
    : { allowed: false, reason: '' };

  const currentStageIndex = useMemo(() => {
    if (!activePlan) return 2;
    switch (activePlan.status) {
      case 'proposed':
        return 2;
      case 'simulated':
        return 3;
      case 'in_review':
        return 4;
      case 'approved':
        return 5;
      case 'applied_sim':
        return 6;
      case 'verified':
        return 7;
      case 'rolled_back':
        return 2;
    }
  }, [activePlan]);

  const targetRuleOutcome = activePlan?.ruleId
    ? latestResults[activePlan.ruleId]?.outcome ?? 'PENDING'
    : 'PENDING';
  const preservationOutcome =
    latestResults['allow-reporting-agent-staging-mart']?.outcome ?? 'PENDING';

  return (
    <div className="space-y-4">
      {/* Safety Banner & Operator Role Bar */}
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-xs font-mono uppercase tracking-wider text-[#E99A65]">
            Safe Simulation-First Remediation Workflow
          </div>
          <p className="text-xs text-[#A3B1AC]">
            Changes execute strictly against the counterfactual workspace snapshot with separation-of-duties approval and rollback contracts. Live production IAM directories are never altered.
          </p>
        </div>

        <div className="flex items-center gap-2 shrink-0 text-xs">
          <UserCheck className="w-4 h-4 text-[#86C7CF]" />
          <span className="text-[#A3B1AC]">Active Operator:</span>
          <select
            value={activeOperator.id}
            onChange={(e) => setActiveOperatorById(e.target.value)}
            aria-label="Switch active operator persona"
            className="px-2.5 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
          >
            {OPERATOR_PERSONAS.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} · {p.role.toUpperCase()}
              </option>
            ))}
          </select>
        </div>
      </div>

      <div className="grid xl:grid-cols-12 gap-4">
        {/* Remediation Queue */}
        <div className="xl:col-span-4 rounded-xl border border-[#293638] bg-[#11191B] p-4 space-y-3">
          <h2 className="text-sm font-display font-semibold text-[#E9E7DF]">
            Remediation Queue ({remediations.length})
          </h2>
          <div className="space-y-2">
            {remediations.map((rem) => {
              const isSel = activePlan?.id === rem.id;
              return (
                <button
                  key={rem.id}
                  type="button"
                  onClick={() => setSelectedRemediationId(rem.id)}
                  className={`w-full text-left rounded-lg border p-3 transition-colors space-y-1.5 ${
                    isSel
                      ? 'border-[#E99A65] bg-[#182326]'
                      : 'border-[#293638] bg-[#0B1012] hover:border-[#86C7CF]/50'
                  }`}
                >
                  <div className="flex items-center justify-between text-[11px] font-mono">
                    <span className="text-[#86C7CF] uppercase">{rem.status}</span>
                    <span className="text-[#BCE4D3]">
                      -{rem.riskReductionEstimate} risk
                    </span>
                  </div>
                  <div className="text-xs font-medium text-[#E9E7DF]">
                    {rem.title}
                  </div>
                  <div className="text-[11px] font-mono text-[#A3B1AC]">
                    Edge: {rem.targetEdgeId} · Proposed by {rem.proposedBy}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Active Remediation Details & Execution Controls */}
        {activePlan && (
          <div className="xl:col-span-8 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-5">
            {/* 8-Stage Lifecycle Progress */}
            <div className="grid grid-cols-4 sm:grid-cols-8 gap-1.5">
              {LIFECYCLE_STEPS.map((step, idx) => (
                <div
                  key={step}
                  className={`rounded border px-2 py-1.5 text-center font-mono text-[10px] ${
                    idx <= currentStageIndex
                      ? 'border-[#E99A65]/70 bg-[#182326] text-[#E99A65]'
                      : 'border-[#293638] bg-[#0B1012] text-[#A3B1AC]'
                  }`}
                >
                  {step}
                </div>
              ))}
            </div>

            <div className="space-y-1.5 border-b border-[#293638] pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                <span className="text-[#86C7CF]">
                  {activePlan.id} · Status: {activePlan.status.toUpperCase()}
                </span>
                <span className="text-[#A3B1AC]">
                  Idempotency: {activePlan.idempotencyKey}
                </span>
              </div>
              <h3 className="text-lg font-display font-semibold text-[#E9E7DF]">
                {activePlan.title}
              </h3>
              <p className="text-xs text-[#A3B1AC] leading-relaxed">
                {activePlan.businessJustification}
              </p>
            </div>

            {/* Permission Diff */}
            <div className="grid sm:grid-cols-2 gap-3 text-xs">
              <div className="rounded-lg border border-[#F07167]/50 bg-[#0B1012] p-3 space-y-1">
                <div className="font-mono text-[11px] text-[#F07167]">
                  - CURRENT GRANT (EXPOSED)
                </div>
                <div className="font-mono text-[#E9E7DF]">
                  {activePlan.currentPermission}
                </div>
              </div>
              <div className="rounded-lg border border-[#BCE4D3]/50 bg-[#0B1012] p-3 space-y-1">
                <div className="font-mono text-[11px] text-[#BCE4D3]">
                  + PROPOSED LEAST-PRIVILEGE STATE
                </div>
                <div className="font-mono text-[#E9E7DF]">
                  {activePlan.proposedPermission}
                </div>
              </div>
            </div>

            {/* Simulation & PathSpec Preservation Verification */}
            <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-4 space-y-3 text-xs">
              <div className="font-mono text-[11px] uppercase text-[#86C7CF]">
                Counterfactual Impact & Legitimate-Access Preservation Verification
              </div>
              <div className="grid sm:grid-cols-2 gap-3">
                <div className="flex items-center justify-between border border-[#293638] rounded p-2.5">
                  <span className="text-[#E9E7DF]">
                    Target PathSpec Invariant
                  </span>
                  <OutcomeLabel outcome={targetRuleOutcome} />
                </div>
                <div className="flex items-center justify-between border border-[#293638] rounded p-2.5">
                  <span className="text-[#E9E7DF]">
                    Preservation: Staging Analytics Mart
                  </span>
                  <OutcomeLabel outcome={preservationOutcome} />
                </div>
              </div>
              <div className="text-[#A3B1AC] font-mono text-[11px]">
                Before paths: {activePlan.beforePathCount} → Simulated after paths:{' '}
                {activePlan.afterPathCount} · Approved by:{' '}
                {activePlan.approvedBy ?? 'Pending peer CISO/Owner review'}
              </div>
            </div>

            {/* Separation of Duties Notice */}
            {!approvalCheck.allowed && activePlan.status !== 'verified' && (
              <div className="rounded-lg border border-[#E8BF73]/50 bg-[#0B1012] p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs">
                <div className="flex items-start gap-2 text-[#E8BF73]">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{approvalCheck.reason}</span>
                </div>
                {activeOperator.id === activePlan.proposedBy && (
                  <button
                    type="button"
                    onClick={() => setActiveOperatorById('marcus-vance-ciso')}
                    className="px-3 py-1.5 rounded border border-[#E8BF73] text-[#E8BF73] font-medium hover:bg-[#E8BF73] hover:text-[#0B1012] shrink-0 transition-colors"
                  >
                    Switch to Marcus Vance (CISO)
                  </button>
                )}
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#293638]">
              <button
                type="button"
                onClick={() => runAction(() => simulateRemediation(activePlan.id))}
                disabled={actionBusy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs font-medium text-[#E9E7DF] hover:border-[#86C7CF] disabled:opacity-40"
              >
                <Play className="w-3.5 h-3.5 text-[#86C7CF]" />
                1. Simulate & Verify Preservation
              </button>

              <button
                type="button"
                onClick={() => runAction(() => approveRemediation(activePlan.id))}
                disabled={actionBusy || !approvalCheck.allowed || activePlan.status === 'approved' || activePlan.status === 'verified'}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs font-medium text-[#BCE4D3] hover:border-[#BCE4D3] disabled:opacity-40"
              >
                <ShieldCheck className="w-3.5 h-3.5" />
                2. Approve (CISO/Owner)
              </button>

              <button
                type="button"
                onClick={() => runAction(() => applyRemediationSim(activePlan.id))}
                disabled={actionBusy || activePlan.status !== 'approved'}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] disabled:opacity-40"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                3. Apply to Simulation & Re-Verify
              </button>

              <button
                type="button"
                onClick={() => runAction(() => rollbackRemediation(activePlan.id))}
                disabled={actionBusy}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#A3B1AC] hover:text-[#F07167] disabled:opacity-40 ml-auto"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                Rollback Simulation
              </button>
            </div>

            {/* Rollback Contract */}
            <div className="rounded border border-[#293638] bg-[#0B1012] p-3 text-xs space-y-1">
              <div className="font-mono text-[11px] text-[#A3B1AC]">
                ROLLBACK RECOVERY PLAN
              </div>
              <p className="text-[#E9E7DF]">{activePlan.rollbackInstructions}</p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
