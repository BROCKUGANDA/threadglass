import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  GitBranch,
  Network,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { EmptyState, SeverityLabel } from '../components/ui';
import { ExposureFinding, Severity } from '../engine/types';

export const ExposurePathsFindingsView: React.FC<{
  mode: 'exposure-paths' | 'findings';
}> = ({ mode }) => {
  const {
    findings,
    selectedFindingId,
    setSelectedFindingId,
    navigate,
    openAnalystWithPrompt,
    createRemediationDraft,
  } = useWorkspace();

  const [severityFilter, setSeverityFilter] = useState<Severity | 'all'>('all');
  const [draftBusy, setDraftBusy] = useState(false);
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  const filtered = useMemo(() => {
    return findings.filter(
      (f) => severityFilter === 'all' || f.severity === severityFilter,
    );
  }, [findings, severityFilter]);

  const activeFinding =
    filtered.find((f) => f.id === selectedFindingId) ?? filtered[0] ?? null;

  const handleDraftRemediation = async (
    finding: ExposureFinding,
  ): Promise<void> => {
    if (draftBusy || !finding.recommendedEdgeId) return;
    setDraftBusy(true);
    try {
      const res = await createRemediationDraft({
        title: `Break ${finding.recommendedEdgeId} (${finding.title.slice(0, 50)})`,
        findingId: finding.id,
        targetEdgeId: finding.recommendedEdgeId,
        proposedAction: 'remove_edge',
        proposedPermission: finding.recommendedAction,
        businessJustification: `Mitigates ${finding.severity} finding (${finding.risk.totalScore}/100).`,
      });
      if (!res.ok || !mountedRef.current) return;
      navigate('remediation');
    } finally {
      if (mountedRef.current) setDraftBusy(false);
    }
  };

  if (findings.length === 0) {
    return (
      <EmptyState
        title="All High-Risk Multi-Hop Paths Mitigated"
        description="Under active counterfactual controls, no indirect attack chains reach critical assets. Inspect PathSpec Studio or reset mitigations to revisit baseline posture."
        actionLabel="Open PathSpec Studio"
        onAction={() => navigate('pathspec')}
      />
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-display font-semibold text-[#E9E7DF]">
            {mode === 'exposure-paths'
              ? `Discovered Multi-Hop Attack Paths (${filtered.length})`
              : `Deterministic Graph Exposure Findings (${filtered.length})`}
          </h2>
          <p className="text-xs text-[#A3B1AC]">
            Derived from graph traversal with transparent 8-factor risk scoring and evidence IDs.
          </p>
        </div>

        <select
          value={severityFilter}
          onChange={(e) => setSeverityFilter(e.target.value as Severity | 'all')}
          aria-label="Filter findings by severity"
          className="px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
        >
          <option value="all">All Severities ({findings.length})</option>
          <option value="critical">Critical</option>
          <option value="high">High</option>
          <option value="medium">Medium</option>
        </select>
      </div>

      <div className="grid xl:grid-cols-12 gap-4">
        <div className="xl:col-span-5 space-y-2.5 max-h-[680px] overflow-y-auto">
          {filtered.length === 0 && (
            <div className="rounded-xl border border-[#293638] bg-[#11191B] p-6 text-center space-y-2">
              <div className="text-xs font-medium text-[#E9E7DF]">
                No {severityFilter} severity findings
              </div>
              <p className="text-[11px] text-[#A3B1AC]">
                Findings exist at other severities. Reset the filter to view them.
              </p>
              <button
                type="button"
                onClick={() => setSeverityFilter('all')}
                className="px-3 py-1.5 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold"
              >
                Show All Findings
              </button>
            </div>
          )}
          {filtered.map((f) => {
            const isSel = activeFinding?.id === f.id;
            return (
              <button
                key={f.id}
                type="button"
                onClick={() => setSelectedFindingId(f.id)}
                className={`w-full text-left rounded-xl border p-4 transition-colors space-y-2 ${
                  isSel
                    ? 'border-[#E99A65] bg-[#182326]'
                    : 'border-[#293638] bg-[#11191B] hover:border-[#86C7CF]/50'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <SeverityLabel severity={f.severity} />
                  <span className="font-mono text-xs text-[#E99A65]">
                    {f.risk.totalScore}/100
                  </span>
                </div>
                <div className="text-xs font-semibold text-[#E9E7DF]">
                  {f.title}
                </div>
                <div className="text-[11px] font-mono text-[#A3B1AC]">
                  {f.category.replace('_', ' ')} · Owner: {f.owner}
                </div>
              </button>
            );
          })}
        </div>

        {activeFinding && (
          <div className="xl:col-span-7 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-5">
            <div className="space-y-2 border-b border-[#293638] pb-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <SeverityLabel severity={activeFinding.severity} />
                <span className="font-mono text-xs text-[#E99A65]">
                  Composite Risk Score: {activeFinding.risk.totalScore} / 100
                </span>
              </div>
              <h3 className="text-lg font-display font-semibold text-[#E9E7DF]">
                {activeFinding.title}
              </h3>
              <p className="text-xs text-[#A3B1AC]">
                Recommended fix: {activeFinding.recommendedAction}
              </p>
            </div>

            {/* 8-Factor Transparent Risk Breakdown */}
            <div className="space-y-2.5">
              <div className="text-xs font-mono uppercase tracking-wider text-[#86C7CF]">
                8-Factor Deterministic Risk Breakdown
              </div>
              <div className="grid sm:grid-cols-2 gap-2.5 text-xs">
                {[
                  ['Privilege Severity', activeFinding.risk.privilegeSeverity],
                  ['Resource Sensitivity', activeFinding.risk.resourceSensitivity],
                  ['Hop Proximity', activeFinding.risk.hopScore],
                  ['Identity Trust Boundary', activeFinding.risk.identityTrustLevel],
                  ['Exposure Conditions', activeFinding.risk.exposureConditions],
                  ['Evidence Freshness', activeFinding.risk.evidenceFreshness],
                  ['Ownership Hygiene', activeFinding.risk.ownershipQuality],
                  ['Control Weakness', activeFinding.risk.controlStrength],
                ].map(([label, score]) => (
                  <div
                    key={String(label)}
                    className="rounded border border-[#293638] bg-[#0B1012] p-2.5 space-y-1"
                  >
                    <div className="flex justify-between">
                      <span className="text-[#A3B1AC]">{label}</span>
                      <span className="font-mono text-[#E9E7DF]">{score}</span>
                    </div>
                    <div className="h-1 bg-[#182326] rounded overflow-hidden">
                      <div
                        className="h-full bg-[#E99A65]"
                        style={{ width: `${Number(score)}%` }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Explanations */}
            <div className="space-y-1.5">
              <div className="text-xs font-medium text-[#E9E7DF]">
                Risk Reasoning
              </div>
              <ul className="space-y-1 text-xs text-[#A3B1AC]">
                {activeFinding.risk.explanations.map((ex, i) => (
                  <li key={i}>· {ex}</li>
                ))}
              </ul>
            </div>

            {/* Attack Paths */}
            {activeFinding.paths.length > 0 && (
              <div className="space-y-2">
                <div className="text-xs font-medium text-[#E9E7DF]">
                  Observed Hop Sequences ({activeFinding.paths.length})
                </div>
                {activeFinding.paths.map((p) => (
                  <div
                    key={p.id}
                    className="rounded border border-[#293638] bg-[#0B1012] p-3 text-xs font-mono space-y-1"
                  >
                    <div className="text-[#E9E7DF]">
                      {p.nodeIds.join(' → ')}
                    </div>
                    <div className="text-[11px] text-[#A3B1AC]">
                      {p.hops} hops · Edges: {p.edgeIds.join(', ')} · Evidence:{' '}
                      {p.evidenceIds.join(', ')}
                    </div>
                  </div>
                ))}
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap gap-2 pt-3 border-t border-[#293638]">
              {activeFinding.recommendedEdgeId && (
                <button
                  type="button"
                  disabled={draftBusy}
                  onClick={() => handleDraftRemediation(activeFinding)}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold disabled:opacity-40"
                >
                  <Wrench className="w-3.5 h-3.5" />
                  Draft Remediation Plan
                </button>
              )}
              <button
                type="button"
                onClick={() =>
                  navigate('counterfactual', {
                    focusNodeId: activeFinding.impactedIdentityIds[0],
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#86C7CF]"
              >
                <GitBranch className="w-3.5 h-3.5 text-[#86C7CF]" />
                Open in Exposure Lab
              </button>
              <button
                type="button"
                onClick={() =>
                  navigate('thread-map', {
                    focusNodeId: activeFinding.impactedIdentityIds[0],
                  })
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
              >
                <Network className="w-3.5 h-3.5 text-[#BCE4D3]" />
                Inspect in Thread Map
              </button>
              <button
                type="button"
                onClick={() =>
                  openAnalystWithPrompt(
                    `Analyze finding "${activeFinding.title}" targeting ${activeFinding.targetResourceId} and verify whether removing ${activeFinding.recommendedEdgeId} preserves legitimate operations.`,
                    activeFinding.impactedIdentityIds[0],
                  )
                }
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#293638] bg-[#182326] text-xs text-[#E99A65]"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Ask AI Analyst
              </button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
