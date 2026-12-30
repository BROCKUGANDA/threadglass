import React, { useMemo, useState } from 'react';
import { Download, Printer, ShieldCheck, Sun } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { formatPathSpecCliReport } from '../engine/pathspec';
import { rowsToCsvWithBom } from '../engine/export';
import { computeWorkspacePosture } from '../engine/posture';
import { calculateNodeRisk } from '../engine/risk';
import { PostureGauge, SeverityLabel, ShowMoreRows } from '../components/ui';

type ReportType =
  | 'executive'
  | 'identity_exposure'
  | 'agent_mcp'
  | 'attack_path'
  | 'pathspec'
  | 'remediation'
  | 'audit';

const REPORT_TYPES: Array<{ id: ReportType; title: string; subtitle: string }> = [
  {
    id: 'executive',
    title: 'Executive Risk Summary',
    subtitle: 'Overall posture, critical exposure paths, and PathSpec readiness',
  },
  {
    id: 'identity_exposure',
    title: 'Identity Exposure Report',
    subtitle: 'Unowned, stale, external, and privileged identity distribution',
  },
  {
    id: 'agent_mcp',
    title: 'AI Agent & MCP Access Report',
    subtitle: 'Autonomous agent delegations, sub-agents, and tool bridges',
  },
  {
    id: 'attack_path',
    title: 'Attack-Path Findings Report',
    subtitle: 'Multi-hop chains with transparent 8-factor risk scoring',
  },
  {
    id: 'pathspec',
    title: 'PathSpec Invariant Compliance',
    subtitle: 'Deterministic reachability pass/fail/inconclusive breakdown',
  },
  {
    id: 'remediation',
    title: 'Remediation Verification Report',
    subtitle: 'Before/after path impact, approvals, and preservation tests',
  },
  {
    id: 'audit',
    title: 'Audit Activity Log Report',
    subtitle: 'Cryptographically hash-chained operator and engine events',
  },
];

function fileStamp(): string {
  return new Date().toISOString().replace(/[:.]/g, '-').slice(0, 19);
}

function downloadText(filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const ReportsView: React.FC = () => {
  const {
    activeTenant,
    nodes,
    edges,
    findings,
    rules,
    latestResults,
    remediations,
    auditLogs,
    integrations,
    hasPermission,
  } = useWorkspace();

  const canExportReports = hasPermission('export_reports');
  const [reportType, setReportType] = useState<ReportType>('executive');
  const [lightPreview, setLightPreview] = useState(false);
  const [reportsShow, setReportsShow] = useState(8);

  const cliSummary = useMemo(
    () =>
      formatPathSpecCliReport(
        'test',
        rules.map((r) => latestResults[r.id]).filter(Boolean),
      ),
    [rules, latestResults],
  );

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

  const aiAgentNodes = useMemo(
    () =>
      nodes.filter(
        (n) =>
          n.category === 'ai_agent' ||
          n.category === 'agent_sub' ||
          n.category === 'mcp_server',
      ),
    [nodes],
  );

  const identityRows = useMemo(
    () =>
      nodes
        .filter((n) => n.kind === 'identity')
        .map((node) => ({
          node,
          risk: calculateNodeRisk(node, edges),
        }))
        .sort((a, b) => b.risk.totalScore - a.risk.totalScore),
    [nodes, edges],
  );

  const downloadJsonReport = () => {
    const payload = {
      reportType,
      generatedAt: new Date().toISOString(),
      workspace: activeTenant,
      syntheticDataset: activeTenant.isDemo,
      summary: {
        postureScore: posture.score,
        postureGrade: posture.grade,
        postureLabel: posture.label,
        postureFactors: posture.factors,
        nodesCount: nodes.length,
        identitiesCount: identityRows.length,
        findingsCount: findings.length,
        pathspecSummary: cliSummary.summary,
        remediationsCount: remediations.length,
      },
      findings,
      pathspecResults: cliSummary.results,
      remediations,
      auditLogs,
    };
    downloadText(
      `threadglass-${reportType}-report-${fileStamp()}.json`,
      JSON.stringify(payload, null, 2),
      'application/json',
    );
  };

  const downloadCsvReport = () => {
    let rows: Array<Array<unknown>> = [];
    switch (reportType) {
      case 'pathspec':
        rows = [
          ['Rule ID', 'Rule Name', 'Version', 'Outcome', 'Paths Found', 'Candidate Break Edges', 'Evidence IDs', 'Reason'],
          ...cliSummary.results.map((res) => [
            res.ruleId,
            res.ruleName,
            res.version,
            res.outcome,
            res.pathsFound.length,
            res.candidateBreakEdgeIds.join('; '),
            res.evidenceIds.join('; '),
            res.reason,
          ]),
        ];
        break;
      case 'remediation':
        rows = [
          ['Plan ID', 'Title', 'Status', 'Target Edge', 'Proposed By', 'Approved By', 'Before Paths', 'After Paths', 'Preservation Passed', 'Risk Reduction Estimate', 'Business Justification'],
          ...remediations.map((rem) => [
            rem.id,
            rem.title,
            rem.status,
            rem.targetEdgeId,
            rem.proposedBy,
            rem.approvedBy ?? '',
            rem.beforePathCount,
            rem.afterPathCount,
            rem.preservationChecks.every((c) => c.passed),
            rem.riskReductionEstimate,
            rem.businessJustification,
          ]),
        ];
        break;
      case 'audit':
        rows = [
          ['ID', 'Timestamp', 'Actor', 'Role', 'Action', 'Target Type', 'Target ID', 'Hash', 'Prev Hash', 'Details'],
          ...auditLogs.map((log) => [
            log.id,
            log.timestamp,
            log.actor,
            log.role,
            log.action,
            log.targetType,
            log.targetId,
            log.hash,
            log.prevHash,
            log.details,
          ]),
        ];
        break;
      case 'agent_mcp':
        rows = [
          ['ID', 'Display Name', 'Category', 'Provider', 'Owner', 'Environment', 'Privilege Level', 'Account State', 'Risk Score', 'Risk Severity'],
          ...aiAgentNodes.map((n) => {
            const risk = calculateNodeRisk(n, edges);
            return [
              n.id,
              n.displayName,
              n.category,
              n.provider,
              n.owner ?? 'Unowned',
              n.environment,
              n.privilegeLevel,
              n.accountState,
              risk.totalScore,
              risk.severity,
            ];
          }),
        ];
        break;
      case 'identity_exposure':
        rows = [
          ['ID', 'Display Name', 'Category', 'Provider', 'Owner', 'Environment', 'Account State', 'Privilege Level', 'Risk Score', 'Risk Severity'],
          ...identityRows.map(({ node, risk }) => [
            node.id,
            node.displayName,
            node.category,
            node.provider,
            node.owner ?? 'Unowned',
            node.environment,
            node.accountState,
            node.privilegeLevel,
            risk.totalScore,
            risk.severity,
          ]),
        ];
        break;
      case 'executive':
        rows = [
          ['Metric', 'Value'],
          ['Report', 'Executive Risk Summary'],
          ['Generated At', new Date().toISOString()],
          ['Workspace', activeTenant.name],
          ['Posture Score', `${posture.score}/100 (${posture.grade} - ${posture.label})`],
          ['Open Findings', findings.length],
          ['Critical Findings', findings.filter((f) => f.severity === 'critical').length],
          ['High Findings', findings.filter((f) => f.severity === 'high').length],
          ['PathSpec Passing', `${cliSummary.summary.passed}/${cliSummary.summary.total}`],
          ['PathSpec Exit Code', cliSummary.exitCode],
          [],
          ['Finding ID', 'Title', 'Severity', 'Risk Score', 'Target Resource', 'Recommended Edge', 'Recommended Action'],
          ...findings.map((f) => [
            f.id,
            f.title,
            f.severity,
            f.risk.totalScore,
            f.targetResourceId,
            f.recommendedEdgeId,
            f.recommendedAction,
          ]),
        ];
        break;
      case 'attack_path':
      default:
        rows = [
          ['Finding ID', 'Title', 'Category', 'Severity', 'Risk Score', 'Target Resource', 'Observed Paths', 'Shortest Hops', 'Recommended Edge', 'Recommended Action', 'Evidence IDs'],
          ...findings.map((f) => [
            f.id,
            f.title,
            f.category,
            f.severity,
            f.risk.totalScore,
            f.targetResourceId,
            f.paths.length,
            f.paths.length > 0 ? Math.min(...f.paths.map((p) => p.hops)) : '',
            f.recommendedEdgeId,
            f.recommendedAction,
            f.evidenceIds.join('; '),
          ]),
        ];
        break;
    }
    downloadText(
      `threadglass-${reportType}-report-${fileStamp()}.csv`,
      rowsToCsvWithBom(rows),
      'text/csv;charset=utf-8;',
    );
  };

  // Light print preview reuses brand tokens (deep ink on paper, steel borders,
  // ivory-tinted wells) instead of raw slate grays, keeping print contrast readable.
  const surfaceClass = lightPreview
    ? 'bg-white text-[#0B1012] border-[#293638]'
    : 'bg-[#11191B] text-[#E9E7DF] border-[#293638]';
  const mutedText = lightPreview
    ? 'text-[rgba(11,16,18,0.62)]'
    : 'text-[#A3B1AC]';
  const boxClass = lightPreview
    ? 'border-[#949A9B] bg-[#FAF9F7]'
    : 'border-[#293638] bg-[#0B1012]';
  const activeReportMeta = REPORT_TYPES.find((r) => r.id === reportType);

  return (
    <div className="space-y-4">
      <div className="tg-no-print rounded-xl border border-[#293638] bg-[#11191B] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Report types">
          {REPORT_TYPES.map((rt) => (
            <button
              key={rt.id}
              type="button"
              role="tab"
              aria-selected={reportType === rt.id}
              onClick={() => setReportType(rt.id)}
              className={`px-3 py-1.5 rounded text-xs font-medium transition-colors ${
                reportType === rt.id
                  ? 'bg-[#E99A65] text-[#0B1012] font-semibold'
                  : 'border border-[#293638] bg-[#0B1012] text-[#A3B1AC] hover:text-[#E9E7DF]'
              }`}
            >
              {rt.title}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setLightPreview((v) => !v)}
            aria-pressed={lightPreview}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
          >
            <Sun className="w-3.5 h-3.5 text-[#E8BF73]" />
            {lightPreview ? 'Dark Mode' : 'Light Print Preview'}
          </button>
          <button
            type="button"
            onClick={downloadCsvReport}
            disabled={!canExportReports}
            title={!canExportReports ? 'Role lacks export permission' : 'Download CSV report'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-[#86C7CF]" />
            CSV
          </button>
          <button
            type="button"
            onClick={downloadJsonReport}
            disabled={!canExportReports}
            title={!canExportReports ? 'Role lacks export permission' : 'Download JSON report'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-[#BCE4D3]" />
            JSON
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            disabled={!canExportReports}
            title={!canExportReports ? 'Role lacks export permission' : 'Print report'}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#E99A65] text-[#0B1012] text-xs font-semibold disabled:opacity-40"
          >
            <Printer className="w-3.5 h-3.5" />
            Print
          </button>
        </div>
      </div>

      {/* Rendered Report Surface */}
      <div className={`rounded-xl border p-6 space-y-6 ${surfaceClass}`}>
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-current/15 pb-4">
          <div>
            <div className="text-xs font-mono uppercase tracking-wider opacity-75">
              THREADGLASS Security Assurance Report · {activeTenant.name}
            </div>
            <h2 className="text-xl font-display font-semibold mt-1">
              {activeReportMeta?.title}
            </h2>
            <p className={`text-xs mt-1 ${mutedText}`}>
              {activeReportMeta?.subtitle}
            </p>
          </div>
          <div className={`text-xs font-mono text-right ${mutedText}`}>
            <div>Snapshot: {activeTenant.snapshotId}</div>
            <div>Dataset: {activeTenant.isDemo ? 'Synthetic Demo' : 'Workspace'}</div>
            <div>Generated: {new Date().toLocaleString()}</div>
          </div>
        </div>

        {/* Summary Metrics Row */}
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
          <div className={`rounded-lg border p-3 flex items-center gap-3 ${boxClass}`}>
            <PostureGauge
              score={posture.score}
              grade={posture.grade}
              label={posture.label}
              compact
            />
            <div>
              <div className={mutedText}>Posture</div>
              <div className="text-sm font-display font-semibold mt-0.5">
                {posture.label}
              </div>
            </div>
          </div>
          <div className={`rounded-lg border p-3 ${boxClass}`}>
            <div className={mutedText}>Graph Entities</div>
            <div className="text-lg font-display font-semibold mt-1">{nodes.length}</div>
          </div>
          <div className={`rounded-lg border p-3 ${boxClass}`}>
            <div className={mutedText}>Open Findings</div>
            <div className="text-lg font-display font-semibold mt-1">
              {findings.length}
            </div>
          </div>
          <div className={`rounded-lg border p-3 ${boxClass}`}>
            <div className={mutedText}>PathSpec Pass Rate</div>
            <div className="text-lg font-display font-semibold mt-1">
              {cliSummary.summary.passed} / {cliSummary.summary.total}
            </div>
          </div>
          <div className={`rounded-lg border p-3 ${boxClass}`}>
            <div className={mutedText}>AI Agents & MCP Bridges</div>
            <div className="text-lg font-display font-semibold mt-1">
              {aiAgentNodes.length}
            </div>
          </div>
        </div>

        {/* Dynamic Report Body */}
        {reportType === 'executive' ? (
          <div className="space-y-4 text-xs">
            <div className="grid sm:grid-cols-4 gap-3">
              {posture.factors.map((factor) => (
                <div key={factor.id} className={`rounded-lg border p-3 space-y-1 ${boxClass}`}>
                  <div className="flex justify-between gap-2">
                    <span className="font-semibold">{factor.label}</span>
                    <span className="font-mono">{factor.score}/100</span>
                  </div>
                  <div className={mutedText}>{factor.detail}</div>
                </div>
              ))}
            </div>
            <div className={`rounded-lg border p-3 ${boxClass}`}>
              <div className="font-semibold mb-1">Executive Summary</div>
              <p className={mutedText}>{posture.summary}</p>
            </div>
            <div className="space-y-2">
              <div className="font-semibold">Priority Exposure Findings</div>
              {findings.length === 0 ? (
                <div className={`rounded-lg border p-3 ${boxClass}`}>
                  No open exposure findings under active counterfactual mitigations.
                </div>
              ) : (
                <div className="space-y-2">
                {findings.slice(0, reportsShow).map((f) => (
                  <div key={f.id} className={`rounded-lg border p-3 space-y-1 ${boxClass}`}>
                    <div className="flex justify-between gap-2 font-semibold">
                      <span>{f.title}</span>
                      <span className="font-mono">
                        {f.severity.toUpperCase()} ({f.risk.totalScore}/100)
                      </span>
                    </div>
                    <div className={mutedText}>
                      Target: {f.targetResourceId} · Recommended edge:{' '}
                      {f.recommendedEdgeId || 'n/a'}
                    </div>
                  </div>
                ))}
                <ShowMoreRows
                  total={findings.length}
                  shown={reportsShow}
                  onClick={() => setReportsShow((prev) => Math.min(findings.length, prev + 10))}
                />
                </div>
              )}
            </div>
          </div>
        ) : reportType === 'identity_exposure' ? (
          <div className="space-y-2 text-xs">
            {identityRows.map(({ node, risk }) => (
              <div
                key={node.id}
                className={`rounded-lg border p-3 flex items-center justify-between gap-3 ${boxClass}`}
              >
                <div className="min-w-0">
                  <div className="font-semibold truncate">{node.displayName}</div>
                  <div className={`font-mono text-[11px] ${mutedText} truncate`}>
                    {node.category} · {node.provider} · Owner: {node.owner ?? 'Unowned'} ·{' '}
                    {node.accountState}
                  </div>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <SeverityLabel severity={risk.severity} />
                  <span className="font-mono">{risk.totalScore}</span>
                </div>
              </div>
            ))}
          </div>
        ) : reportType === 'pathspec' ? (
          <div className="space-y-2 text-xs">
            {cliSummary.results.map((res) => (
              <div
                key={res.executionId}
                className={`rounded-lg border p-3 flex items-center justify-between gap-3 ${boxClass}`}
              >
                <div>
                  <div className="font-semibold">{res.ruleName}</div>
                  <div className={`font-mono text-[11px] ${mutedText}`}>{res.reason}</div>
                </div>
                <span className="font-mono font-semibold">{res.outcome}</span>
              </div>
            ))}
          </div>
        ) : reportType === 'agent_mcp' ? (
          <div className="space-y-2 text-xs">
            {aiAgentNodes.map((n) => (
              <div
                key={n.id}
                className={`rounded-lg border p-3 flex items-center justify-between gap-3 ${boxClass}`}
              >
                <div>
                  <div className="font-semibold">{n.displayName}</div>
                  <div className={`font-mono text-[11px] ${mutedText}`}>
                    {n.category} · {n.provider} · Owner: {n.owner ?? 'Unowned'}
                  </div>
                </div>
                <span className="font-mono">{n.privilegeLevel}</span>
              </div>
            ))}
          </div>
        ) : reportType === 'remediation' ? (
          <div className="space-y-2 text-xs">
            {remediations.map((rem) => (
              <div key={rem.id} className={`rounded-lg border p-3 space-y-1 ${boxClass}`}>
                <div className="flex justify-between font-semibold">
                  <span>{rem.title}</span>
                  <span className="font-mono uppercase">{rem.status}</span>
                </div>
                <div className={mutedText}>{rem.businessJustification}</div>
              </div>
            ))}
          </div>
        ) : reportType === 'audit' ? (
          <div className="space-y-2 text-xs">
            {auditLogs.map((ev) => (
              <div key={ev.id} className={`rounded-lg border p-3 space-y-1 ${boxClass}`}>
                <div className="flex justify-between font-mono gap-2">
                  <span>{ev.action}</span>
                  <span>{ev.hash}</span>
                </div>
                <div className={mutedText}>{ev.details}</div>
              </div>
            ))}
          </div>
        ) : (
          <div className="space-y-2 text-xs">
            {findings.map((f) => (
              <div key={f.id} className={`rounded-lg border p-3 space-y-1 ${boxClass}`}>
                <div className="flex justify-between font-semibold gap-2">
                  <span>{f.title}</span>
                  <span className="font-mono">
                    {f.severity.toUpperCase()} ({f.risk.totalScore}/100)
                  </span>
                </div>
                <div className={mutedText}>
                  Target: {f.targetResourceId} · Fix: {f.recommendedAction}
                </div>
              </div>
            ))}
          </div>
        )}

        <div className={`text-[11px] border-t border-current/15 pt-3 flex flex-wrap items-start justify-between gap-2 ${mutedText}`}>
          <span>
            Methodology distinction: Source observations originate from normalized connector
            snapshots; analytical scores and counterfactual paths are computed deterministically
            by THREADGLASS graph traversal.
          </span>
          <span className="inline-flex items-center gap-1 font-mono shrink-0">
            <ShieldCheck className="w-3.5 h-3.5" />
            Posture {posture.grade}
          </span>
        </div>
      </div>
    </div>
  );
};
