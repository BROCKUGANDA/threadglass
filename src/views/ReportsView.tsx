import React, { useMemo, useState } from 'react';
import { Download, Printer, Sun } from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { formatPathSpecCliReport } from '../engine/pathspec';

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

export const ReportsView: React.FC = () => {
  const {
    activeTenant,
    nodes,
    findings,
    rules,
    latestResults,
    remediations,
    auditLogs,
  } = useWorkspace();

  const [reportType, setReportType] = useState<ReportType>('executive');
  const [lightPreview, setLightPreview] = useState(false);

  const cliSummary = useMemo(
    () =>
      formatPathSpecCliReport(
        'test',
        rules.map((r) => latestResults[r.id]).filter(Boolean),
      ),
    [rules, latestResults],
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

  const downloadJsonReport = () => {
    const payload = {
      reportType,
      generatedAt: new Date().toISOString(),
      workspace: activeTenant,
      syntheticDataset: activeTenant.isDemo,
      summary: {
        nodesCount: nodes.length,
        findingsCount: findings.length,
        pathspecSummary: cliSummary.summary,
        remediationsCount: remediations.length,
      },
      findings,
      pathspecResults: cliSummary.results,
      remediations,
      auditLogs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `threadglass-${reportType}-report.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadCsvReport = () => {
    const rows = [
      ['Finding ID', 'Title', 'Severity', 'Risk Score', 'Target Resource', 'Recommended Edge'].join(','),
      ...findings.map((f) =>
        [
          f.id,
          `"${f.title.replace(/"/g, '""')}"`,
          f.severity,
          f.risk.totalScore,
          f.targetResourceId,
          f.recommendedEdgeId,
        ].join(','),
      ),
    ];
    const blob = new Blob([rows.join('\n')], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `threadglass-${reportType}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const surfaceClass = lightPreview
    ? 'bg-white text-slate-900 border-slate-300'
    : 'bg-[#11191B] text-[#E9E7DF] border-[#293638]';
  const mutedText = lightPreview ? 'text-slate-600' : 'text-[#A3B1AC]';
  const boxClass = lightPreview
    ? 'border-slate-200 bg-slate-50'
    : 'border-[#293638] bg-[#0B1012]';

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          {REPORT_TYPES.map((rt) => (
            <button
              key={rt.id}
              type="button"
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
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
          >
            <Sun className="w-3.5 h-3.5 text-[#E8BF73]" />
            {lightPreview ? 'Dark Mode' : 'Light Print Preview'}
          </button>
          <button
            type="button"
            onClick={downloadCsvReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
          >
            <Download className="w-3.5 h-3.5 text-[#86C7CF]" />
            CSV
          </button>
          <button
            type="button"
            onClick={downloadJsonReport}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
          >
            <Download className="w-3.5 h-3.5 text-[#BCE4D3]" />
            JSON
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#E99A65] text-[#0B1012] text-xs font-semibold"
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
              {REPORT_TYPES.find((r) => r.id === reportType)?.title}
            </h2>
            <p className={`text-xs mt-1 ${mutedText}`}>
              {REPORT_TYPES.find((r) => r.id === reportType)?.subtitle}
            </p>
          </div>
          <div className={`text-xs font-mono text-right ${mutedText}`}>
            <div>Snapshot: {activeTenant.snapshotId}</div>
            <div>Dataset: {activeTenant.isDemo ? 'Synthetic Demo' : 'Workspace'}</div>
          </div>
        </div>

        {/* Summary Metrics Row */}
        <div className="grid sm:grid-cols-4 gap-3 text-xs">
          <div className={`rounded-lg border p-3 ${boxClass}`}>
            <div className={mutedText}>Graph Entities</div>
            <div className="text-lg font-display font-semibold mt-1">
              {nodes.length}
            </div>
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
        {reportType === 'pathspec' ? (
          <div className="space-y-2 text-xs">
            {cliSummary.results.map((res) => (
              <div
                key={res.executionId}
                className={`rounded-lg border p-3 flex items-center justify-between gap-3 ${boxClass}`}
              >
                <div>
                  <div className="font-semibold">{res.ruleName}</div>
                  <div className={`font-mono text-[11px] ${mutedText}`}>
                    {res.reason}
                  </div>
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
                <div className="flex justify-between font-mono">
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
                <div className="flex justify-between font-semibold">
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

        <div className={`text-[11px] border-t border-current/15 pt-3 ${mutedText}`}>
          Methodology distinction: Source observations originate from normalized connector snapshots; analytical scores and counterfactual paths are computed deterministically by THREADGLASS graph traversal.
        </div>
      </div>
    </div>
  );
};
