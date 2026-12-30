import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Box,
  Camera,
  CheckCircle2,
  Compass,
  FileBarChart2,
  GitBranch,
  Layers,
  Network,
  Play,
  PlayCircle,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  TrendingUp,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { PostureGauge, MetricCard, OutcomeLabel, SeverityLabel, ShowMoreRows } from '../components/ui';
import { computeWorkspacePosture, estimateSnapshotPosture } from '../engine/posture';

export const CommandOverviewView: React.FC = () => {
  const {
    nodes,
    edges,
    mitigatedEdgeIds,
    findings,
    rules,
    latestResults,
    remediations,
    integrations,
    auditLogs,
    navigate,
    openAnalystWithPrompt,
    onboardingProgress,
    startGuidedTour,
    runAllPathSpecRules,
    captureSnapshot,
    resetMitigations,
    snapshots,
  } = useWorkspace();
  const [auditShow, setAuditShow] = useState(5);
  const [findingsShow, setFindingsShow] = useState(4);

  const posture = useMemo(
    () =>
      computeWorkspacePosture({
        findings,
        rules,
        latestResults,
        nodes,
        edges,
        integrations,
      }),
    [findings, rules, latestResults, nodes, edges, integrations],
  );

  const postureTrend = useMemo(
    () =>
      snapshots
        .slice(0, 8)
        .reverse()
        .map((s) => ({
          id: s.id,
          label: s.label,
          score: estimateSnapshotPosture(s),
        })),
    [snapshots],
  );
  const trendDelta =
    postureTrend.length >= 2
      ? postureTrend[postureTrend.length - 1].score - postureTrend[0].score
      : 0;

  const stats = useMemo(() => {
    const identities = nodes.filter((n) => n.kind === 'identity');
    const resources = nodes.filter((n) => n.kind === 'resource');
    const criticalResources = resources.filter(
      (r) => r.sensitivity === 'critical',
    );
    const aiAgents = identities.filter(
      (i) =>
        i.category === 'ai_agent' ||
        i.category === 'agent_sub' ||
        i.category === 'mcp_server',
    );
    const unownedIdentities = identities.filter((i) => !i.owner);
    const staleIdentities = identities.filter(
      (i) => i.accountState === 'stale' || i.accountState === 'orphaned',
    );
    const failingPathSpecs = rules.filter(
      (r) => latestResults[r.id]?.outcome === 'FAIL',
    );
    const passingPathSpecs = rules.filter(
      (r) => latestResults[r.id]?.outcome === 'PASS',
    );
    const avgFindingScore =
      findings.length > 0
        ? Math.round(
            findings.reduce((acc, f) => acc + f.risk.totalScore, 0) /
              findings.length,
          )
        : 0;

    return {
      identityCount: identities.length,
      resourceCount: resources.length,
      criticalCount: criticalResources.length,
      aiAgentCount: aiAgents.length,
      unownedCount: unownedIdentities.length,
      staleCount: staleIdentities.length,
      failingRules: failingPathSpecs.length,
      passingRules: passingPathSpecs.length,
      avgFindingScore,
      pendingRemediations: remediations.filter(
        (r) => r.status !== 'verified' && r.status !== 'rolled_back',
      ).length,
    };
  }, [nodes, findings, rules, latestResults, remediations]);

  const categoryBreakdown = useMemo(() => {
    const counts = new Map<string, number>();
    for (const n of nodes) {
      if (n.kind !== 'identity') continue;
      counts.set(n.category, (counts.get(n.category) ?? 0) + 1);
    }
    return Array.from(counts.entries()).sort((a, b) => b[1] - a[1]);
  }, [nodes]);

  const degradedConnectors = integrations.filter((c) => c.status === 'degraded');

  return (
    <div className="space-y-6">
      {/* Executive Banner */}
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4">
        <div className="space-y-1 min-w-0 flex-1">
          <div className="text-xs font-mono uppercase tracking-[0.12em] text-[#E99A65]">
            Posture Command Overview · {nodes.length} Nodes / {edges.length} Edges
          </div>
          <h2 className="text-xl font-display font-semibold text-[#E9E7DF]">
            {findings.length > 0
              ? `${findings.length} Multi-Hop Exposure Findings Active Across ${stats.criticalCount} Critical Assets`
              : 'All Critical Exposure Findings Isolated Under Active Mitigations'}
          </h2>
          <p className="text-xs text-[#A3B1AC]">
            {mitigatedEdgeIds.length > 0
              ? `${mitigatedEdgeIds.length} counterfactual mitigation(s) active in workspace simulation.`
              : 'Baseline graph state loaded. Inspect the Maya Chen → Nexus AI Agent → Prod Customer Ledger chain or run PathSpec checks.'}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 xl:max-w-[540px] xl:justify-end shrink-0">
          <button
            type="button"
            onClick={() => navigate('capabilities')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-[#BCE4D3]/45 bg-[#0B1012] text-xs font-medium text-[#BCE4D3] hover:border-[#BCE4D3] whitespace-nowrap"
          >
            <Layers className="w-3.5 h-3.5" />
            Capabilities Suite
          </button>
          <button
            type="button"
            onClick={() => navigate('telemetry-3d')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-[#22D3EE]/40 bg-[#06090D] text-xs font-medium text-[#22D3EE] hover:border-[#22D3EE] whitespace-nowrap"
          >
            <Box className="w-3.5 h-3.5" />
            3D Telemetry Hub
          </button>
          <button
            type="button"
            onClick={() => navigate('config-wizard')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs font-medium text-[#E9E7DF] hover:border-[#86C7CF] whitespace-nowrap"
          >
            <Sliders className="w-3.5 h-3.5 text-[#86C7CF]" />
            Setup Wizard
          </button>
          <button
            type="button"
            onClick={() => navigate('thread-map')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs font-medium text-[#E9E7DF] hover:border-[#86C7CF] whitespace-nowrap"
          >
            <Network className="w-3.5 h-3.5 text-[#86C7CF]" />
            Open Thread Map
          </button>
          <button
            type="button"
            onClick={() => navigate('counterfactual')}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] whitespace-nowrap"
          >
            <GitBranch className="w-3.5 h-3.5" />
            Simulate Blast Radius
          </button>
          <button
            type="button"
            onClick={() =>
              openAnalystWithPrompt(
                'Summarize our highest-risk indirect access paths and recommend the safest counterfactual fix.',
              )
            }
            className="inline-flex items-center gap-2 px-4 py-2 rounded-md border border-[#293638] bg-[#182326] text-xs font-medium text-[#E99A65] hover:border-[#E99A65] whitespace-nowrap"
          >
            <Sparkles className="w-3.5 h-3.5" />
            Ask AI Analyst
          </button>
        </div>
      </div>

      {/* Day-1 Onboarding Launchpad Strip */}
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-start sm:items-center gap-3.5 min-w-0 flex-1">
          <div className="w-9 h-9 rounded-lg border border-[#293638] bg-[#0B1012] flex items-center justify-center shrink-0">
            <Compass className="w-4 h-4 text-[#86C7CF]" />
          </div>
          <div className="space-y-1.5 min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
              <span className="text-xs font-display font-semibold text-[#E9E7DF]">
                Workspace Onboarding · {onboardingProgress.milestoneTier}
              </span>
              <span className="text-[11px] font-mono text-[#86C7CF] tabular-nums">
                {onboardingProgress.completedCount}/{onboardingProgress.totalCount} Steps Complete ({onboardingProgress.percentComplete}%)
              </span>
            </div>
            <div className="max-w-md h-1.5 rounded bg-[#0B1012] overflow-hidden">
              <div
                className="h-full bg-[#86C7CF] transition-all"
                style={{ width: `${onboardingProgress.percentComplete}%` }}
              />
            </div>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => startGuidedTour(0)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#86C7CF]/50 bg-[#0B1012] text-xs font-medium text-[#86C7CF] hover:border-[#86C7CF] whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            Start 7-Stage Guided Tour
          </button>
          <button
            type="button"
            onClick={() => navigate('onboarding')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#182326] border border-[#293638] text-xs font-medium text-[#E9E7DF] hover:border-[#E99A65] whitespace-nowrap"
          >
            Open Onboarding Hub
            <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Composite Posture Score, Trend & Quick Actions */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4 min-w-0">
              <PostureGauge
                score={posture.score}
                grade={posture.grade}
                label={posture.label}
              />
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-[#293638] bg-[#0B1012] px-2.5 py-1 font-mono text-[11px] text-[#A3B1AC]">
                <ShieldCheck className="w-3.5 h-3.5 text-[#86C7CF]" />
                Posture {posture.grade} · {posture.score}/100
              </div>
              {postureTrend.length >= 2 && (
                <div
                  className={`inline-flex items-center gap-1 font-mono text-[11px] ${
                    trendDelta >= 0 ? 'text-[#BCE4D3]' : 'text-[#F07167]'
                  }`}
                >
                  <TrendingUp className="w-3.5 h-3.5" />
                  {trendDelta >= 0 ? '+' : ''}
                  {trendDelta} pts vs window start
                </div>
              )}
            </div>
          </div>
          <p className="text-xs text-[#A3B1AC] leading-relaxed">{posture.summary}</p>
          <div className="grid sm:grid-cols-2 gap-3">
            {posture.factors.map((factor) => (
              <div key={factor.id} className="space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-[#E9E7DF] font-medium">{factor.label}</span>
                  <span className="font-mono text-[11px] text-[#A3B1AC]">
                    {factor.score}/100 · {Math.round(factor.weight * 100)}%
                  </span>
                </div>
                <div className="h-1.5 rounded bg-[#0B1012] overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      factor.score >= 70
                        ? 'bg-[#34D399]'
                        : factor.score >= 45
                          ? 'bg-[#E8BF73]'
                          : 'bg-[#F07167]'
                    }`}
                    style={{ width: `${factor.score}%` }}
                  />
                </div>
                <div className="text-[11px] text-[#A3B1AC] leading-snug">
                  {factor.detail}
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-5 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
              Operations Quick Actions
            </h3>
            <span className="font-mono text-[10px] uppercase tracking-wider text-[#A3B1AC]">
              {mitigatedEdgeIds.length} mitigation(s) active
            </span>
          </div>

          {postureTrend.length >= 2 && (
            <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-3">
              <div className="flex items-center justify-between text-[11px] font-mono text-[#A3B1AC] mb-2">
                <span>Posture Snapshot Trend (latest {postureTrend.length})</span>
                <span>
                  {postureTrend.length} of {snapshots.length} captures shown
                </span>
              </div>
              <svg
                viewBox="0 0 200 44"
                className="w-full h-11"
                role="img"
                aria-label="Posture score trend across captured snapshots"
              >
                <polyline
                  fill="none"
                  stroke="#86C7CF"
                  strokeWidth="2"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                  points={postureTrend
                    .map((point, index) => {
                      const x =
                        postureTrend.length === 1
                          ? 100
                          : (index / (postureTrend.length - 1)) * 196 + 2;
                      const y = 40 - (Math.max(0, Math.min(100, point.score)) / 100) * 36;
                      return `${x},${y}`;
                    })
                    .join(' ')}
                />
                {postureTrend.map((point, index) => {
                  const x =
                    postureTrend.length === 1
                      ? 100
                      : (index / (postureTrend.length - 1)) * 196 + 2;
                  const y = 40 - (Math.max(0, Math.min(100, point.score)) / 100) * 36;
                  return (
                    <circle
                      key={point.id}
                      cx={x}
                      cy={y}
                      r="2.6"
                      fill="#E99A65"
                    />
                  );
                })}
              </svg>
            </div>
          )}

          <div className="grid sm:grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => runAllPathSpecRules()}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] transition-colors"
            >
              <PlayCircle className="w-3.5 h-3.5" />
              Run PathSpec Suite
            </button>
            <button
              type="button"
              onClick={() => captureSnapshot(`Manual Snapshot · ${findings.length} findings`)}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#86C7CF] transition-colors"
            >
              <Camera className="w-3.5 h-3.5 text-[#86C7CF]" />
              Capture Snapshot
            </button>
            <button
              type="button"
              onClick={() => navigate('reports')}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#BCE4D3] transition-colors"
            >
              <FileBarChart2 className="w-3.5 h-3.5 text-[#BCE4D3]" />
              Build Report
            </button>
            <button
              type="button"
              onClick={() => resetMitigations()}
              disabled={mitigatedEdgeIds.length === 0}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#F07167] disabled:opacity-40 transition-colors"
            >
              <RotateCcw className="w-3.5 h-3.5 text-[#F07167]" />
              Reset Mitigations
            </button>
          </div>
          <p className="text-[11px] text-[#A3B1AC] leading-relaxed">
            PathSpec runs and snapshots are recorded in the tamper-evident evidence
            chain and persist locally across reloads.
          </p>
        </div>
      </div>

      {/* Live Computed KPIs */}
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <MetricCard
          label="Total Identities Mapped"
          value={stats.identityCount}
          sublabel={`${stats.unownedCount} unowned · ${stats.staleCount} stale/orphaned`}
          accent="mist"
          onClick={() => navigate('identities')}
        />
        <MetricCard
          label="AI Agents & MCP Bridges"
          value={stats.aiAgentCount}
          sublabel={`${stats.resourceCount} target cloud & SaaS assets`}
          accent="copper"
          onClick={() => navigate('thread-map')}
        />
        <MetricCard
          label="Open Exposure Findings"
          value={findings.length}
          sublabel={`Mean path risk ${stats.avgFindingScore}/100`}
          accent={findings.length > 0 ? 'coral' : 'mint'}
          onClick={() => navigate('findings')}
        />
        <MetricCard
          label="PathSpec Invariants"
          value={`${stats.passingRules}/${rules.length} PASS`}
          sublabel={
            stats.failingRules > 0
              ? `${stats.failingRules} invariant(s) currently failing`
              : 'All enabled rules passing'
          }
          accent={stats.failingRules > 0 ? 'coral' : 'mint'}
          onClick={() => navigate('pathspec')}
        />
      </div>

      {/* Degraded Connector Honesty Alert */}
      {degradedConnectors.length > 0 && (
        <div className="rounded-xl border border-[#E8BF73]/60 bg-[#11191B] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="w-4 h-4 text-[#E8BF73] shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-semibold text-[#E9E7DF]">
                Partial Telemetry Coverage: {degradedConnectors[0].name} (
                {degradedConnectors[0].coveragePct}%)
              </div>
              <p className="text-[#A3B1AC] mt-0.5">
                {degradedConnectors[0].errorMessage}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => navigate('integrations')}
            className="px-3 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-xs text-[#E8BF73] hover:border-[#E8BF73] shrink-0"
          >
            Inspect Connectors
          </button>
        </div>
      )}

      {/* Middle Split: Priority Attack Findings & PathSpec Verification Matrix */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-7 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
              Priority Indirect Exposure Paths
            </h3>
            <button
              type="button"
              onClick={() => navigate('exposure-paths')}
              className="text-xs text-[#86C7CF] hover:underline inline-flex items-center gap-1"
            >
              View all paths <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          {findings.length === 0 ? (
            <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-4 text-xs text-[#BCE4D3] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4" />
              No multi-hop high-risk exposure paths remain under active counterfactual mitigations.
            </div>
          ) : (
            <div className="space-y-2.5">
              {findings.slice(0, findingsShow).map((f) => (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => navigate('findings', { findingId: f.id })}
                  className="w-full text-left rounded-lg border border-[#293638] bg-[#0B1012] p-3.5 hover:border-[#E99A65]/60 transition-colors space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <SeverityLabel severity={f.severity} />
                    <span className="font-mono text-xs text-[#E99A65]">
                      Risk {f.risk.totalScore}/100
                    </span>
                  </div>
                  <div className="text-xs font-medium text-[#E9E7DF]">
                    {f.title}
                  </div>
                  {f.paths[0] && (
                    <div className="text-[11px] font-mono text-[#A3B1AC] truncate">
                      {f.paths[0].nodeIds.join(' → ')}
                    </div>
                  )}
                </button>
              ))}
              <ShowMoreRows
                total={findings.length}
                shown={findingsShow}
                onClick={() => setFindingsShow((prev) => Math.min(findings.length, prev + 10))}
              />
            </div>
          )}
        </div>

        <div className="lg:col-span-5 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
              PathSpec Invariant Status
            </h3>
            <button
              type="button"
              onClick={() => navigate('pathspec')}
              className="text-xs text-[#86C7CF] hover:underline inline-flex items-center gap-1"
            >
              Open Studio <ArrowRight className="w-3 h-3" />
            </button>
          </div>

          <div className="space-y-2">
            {rules.map((r) => {
              const res = latestResults[r.id];
              return (
                <button
                  key={r.id}
                  type="button"
                  onClick={() => navigate('pathspec', { ruleId: r.id })}
                  className="w-full text-left rounded-lg border border-[#293638] bg-[#0B1012] p-3 hover:border-[#86C7CF]/50 flex items-center justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-[#E9E7DF] truncate">
                      {r.name}
                    </div>
                    <div className="text-[11px] font-mono text-[#A3B1AC] truncate">
                      {r.subject.identity} → {r.target.resource}
                    </div>
                  </div>
                  <OutcomeLabel outcome={res?.outcome ?? 'PENDING'} />
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Bottom Split: Identity Mix + Recent Audit Timeline */}
      <div className="grid lg:grid-cols-12 gap-4">
        <div className="lg:col-span-5 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-3">
          <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
            Identity Universe Breakdown
          </h3>
          <div className="space-y-2">
            {categoryBreakdown.map(([cat, count]) => (
              <div key={cat} className="space-y-1">
                <div className="flex justify-between text-xs">
                  <span className="font-mono text-[#E9E7DF]">{cat}</span>
                  <span className="font-mono text-[#A3B1AC]">{count}</span>
                </div>
                <div className="h-1.5 rounded bg-[#0B1012] overflow-hidden">
                  <div
                    className="h-full bg-[#86C7CF]"
                    style={{
                      width: `${Math.min(100, (count / stats.identityCount) * 100)}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        </div>

        <div className="lg:col-span-7 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
              Recent Cryptographic Audit Activity
            </h3>
            <button
              type="button"
              onClick={() => navigate('evidence')}
              className="text-xs text-[#86C7CF] hover:underline"
            >
              Inspect Vault
            </button>
          </div>
          <div className="divide-y divide-[#293638]/70 text-xs">
            {auditLogs.slice(0, auditShow).map((ev) => (
              <div key={ev.id} className="py-2.5 space-y-1">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono text-[#E99A65]">{ev.action}</span>
                  <span
                    className="font-mono text-[11px] text-[#A3B1AC] truncate max-w-[190px]"
                    title={ev.hash}
                  >
                    {ev.hash.length > 22 ? `${ev.hash.slice(0, 22)}…` : ev.hash}
                  </span>
                </div>
                <div className="text-[#E9E7DF]">{ev.details}</div>
                <div className="text-[11px] text-[#A3B1AC]">
                  {ev.actor} · {ev.role}
                </div>
              </div>
            ))}
          </div>
          <ShowMoreRows
            total={auditLogs.length}
            shown={auditShow}
            onClick={() => setAuditShow((prev) => Math.min(auditLogs.length, prev + 10))}
          />
        </div>
      </div>
    </div>
  );
};
