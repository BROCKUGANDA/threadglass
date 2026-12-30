import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  Lock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { DetailDrawer, formatTimestamp } from '../components/ui';
import { EvidenceRecord } from '../engine/types';
import {
  summarizeChainVerification,
  verifyAuditChain,
  verifyEvidenceChain,
} from '../engine/integrity';
import { rowsToCsvWithBom } from '../engine/export';

function triggerDownload(filename: string, content: string, type: string): void {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export const EvidenceVaultView: React.FC = () => {
  const { evidence, auditLogs, hasPermission, showToast } = useWorkspace();
  const canExport = hasPermission('export_reports');
  const [tab, setTab] = useState<'evidence' | 'audit'>('evidence');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [selectedEvidence, setSelectedEvidence] =
    useState<EvidenceRecord | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  useEffect(() => {
    if (refreshTick === 0) return;
    if (verification.valid) {
      showToast('success', 'Evidence chain re-verified — all records intact.');
    } else {
      showToast(
        'error',
        `Chain re-verify found ${verification.issueCount} issue(s). Review the tamper list below.`,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [refreshTick]);

  const filteredEvidence = useMemo(() => {
    return evidence.filter((ev) => {
      if (categoryFilter !== 'all' && ev.category !== categoryFilter) {
        return false;
      }
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          ev.id.toLowerCase().includes(q) ||
          ev.summary.toLowerCase().includes(q) ||
          ev.sourceSystem.toLowerCase().includes(q) ||
          ev.relatedEntityId.toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [evidence, categoryFilter, search]);

  const verification = useMemo(() => {
    void refreshTick;
    const evidenceResult = verifyEvidenceChain(evidence, { allowTruncatedHead: true });
    const auditResult = verifyAuditChain(auditLogs, { allowTruncatedHead: true });
    return {
      evidence: evidenceResult,
      audit: auditResult,
      valid: evidenceResult.valid && auditResult.valid,
      issueCount: evidenceResult.issues.length + auditResult.issues.length,
      checkedAt: new Date().toISOString(),
    };
  }, [evidence, auditLogs, refreshTick]);

  const exportVaultJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      integrityModel: 'local-hash-chained-tamper-evidence',
      verification: {
        valid: verification.valid,
        evidence: {
          valid: verification.evidence.valid,
          recordsChecked: verification.evidence.recordsChecked,
          verifiedPayloads: verification.evidence.verifiedPayloads,
          linkageOnly: verification.evidence.linkageOnly,
          headHash: verification.evidence.headHash,
          issues: verification.evidence.issues,
        },
        audit: {
          valid: verification.audit.valid,
          recordsChecked: verification.audit.recordsChecked,
          verifiedPayloads: verification.audit.verifiedPayloads,
          linkageOnly: verification.audit.linkageOnly,
          headHash: verification.audit.headHash,
          issues: verification.audit.issues,
        },
      },
      evidence: filteredEvidence,
      auditLogs,
    };
    triggerDownload(
      'threadglass-evidence-vault.json',
      JSON.stringify(payload, null, 2),
      'application/json',
    );
  };

  const exportVaultCsv = () => {
    const rows: Array<Array<unknown>> = [
      [
        'id',
        'category',
        'sourceSystem',
        'sourceObjectId',
        'snapshotId',
        'collectedAt',
        'confidence',
        'redactionStatus',
        'relatedEntityId',
        'hash',
        'prevHash',
        'summary',
      ],
      ...filteredEvidence.map((ev) => [
        ev.id,
        ev.category,
        ev.sourceSystem,
        ev.sourceObjectId,
        ev.snapshotId,
        ev.collectedAt,
        ev.confidence,
        ev.redactionStatus,
        ev.relatedEntityId,
        ev.hash,
        ev.prevHash,
        ev.summary,
      ]),
    ];
    triggerDownload(
      'threadglass-evidence-vault.csv',
      rowsToCsvWithBom(rows),
      'text/csv;charset=utf-8;',
    );
  };

  const verificationIssues = [
    ...verification.evidence.issues,
    ...verification.audit.issues,
  ];

  const copyVaultDiagnostics = () => {
    const lines = [
      'THREADGLASS Evidence Vault diagnostics',
      `checkedAt: ${verification.checkedAt}`,
      `chainValid: ${verification.valid ? 'true' : 'false'}`,
      '',
      ...verificationIssues.map((issue) => `[${issue.code}] ${issue.message}`),
    ];
    navigator.clipboard
      ?.writeText(lines.join('\n'))
      .then(() => showToast('success', 'Verification diagnostics copied.'))
      .catch(() =>
        showToast('error', 'Clipboard copy failed. Copy the issue list manually or allow clipboard access.'),
      );
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-mono text-[#BCE4D3]">
            <Lock className="w-3.5 h-3.5" />
            Local Hash-Chained Tamper-Evident Store
          </div>
          <p className="text-xs text-[#A3B1AC]">
            Links every PathSpec run, simulation, and snapshot observation via deterministic
            prevHash → hash digests (local tamper-evidence, not external ledger certification).
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setRefreshTick((v) => v + 1)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#86C7CF]"
          >
            <RefreshCw className="w-3.5 h-3.5 text-[#86C7CF]" />
            Re-Verify Chain
          </button>
          <button
            type="button"
            onClick={copyVaultDiagnostics}
            aria-label="Copy verification diagnostics including issue codes"
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#86C7CF]"
          >
            <Copy className="w-3.5 h-3.5 text-[#A3B1AC]" />
            Copy diagnostics
          </button>
          <button
            type="button"
            onClick={exportVaultCsv}
            disabled={!canExport}
            title={!canExport ? 'Role lacks export permission' : 'Download evidence CSV'}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#86C7CF] disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-[#BCE4D3]" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={exportVaultJson}
            disabled={!canExport}
            title={!canExport ? 'Role lacks export permission' : 'Download evidence JSON'}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#86C7CF] disabled:opacity-40"
          >
            <Download className="w-3.5 h-3.5 text-[#86C7CF]" />
            Export Vault JSON
          </button>
        </div>
      </div>

      {/* Live Chain Integrity Verification Banner */}
      <div
        role="status"
        aria-live="polite"
        className={`rounded-xl border p-4 space-y-3 ${
          verification.valid
            ? 'border-[#BCE4D3]/45 bg-[#11191B]'
            : 'border-[#F07167]/70 bg-[#11191B]'
        }`}
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-3">
            {verification.valid ? (
              <ShieldCheck className="w-5 h-5 text-[#BCE4D3] shrink-0 mt-0.5" />
            ) : (
              <ShieldAlert className="w-5 h-5 text-[#F07167] shrink-0 mt-0.5" />
            )}
            <div className="space-y-1">
              <div
                className={`text-xs font-display font-semibold ${
                  verification.valid ? 'text-[#BCE4D3]' : 'text-[#F07167]'
                }`}
              >
                {verification.valid
                  ? 'Chain Integrity Verified'
                  : `Chain Integrity Failure · ${verification.issueCount} issue(s)`}
              </div>
              <div className="text-[11px] text-[#A3B1AC] leading-relaxed">
                Evidence: {summarizeChainVerification(verification.evidence)}
                <br />
                Audit: {summarizeChainVerification(verification.audit)}
              </div>
            </div>
          </div>
          <div className="text-right font-mono text-[10px] text-[#A3B1AC] space-y-1">
            <div>
              Evidence head:{' '}
              <span className="text-[#E9E7DF]">
                {verification.evidence.headHash ?? 'none'}
              </span>
            </div>
            <div>
              Audit head:{' '}
              <span className="text-[#E9E7DF]">
                {verification.audit.headHash ?? 'none'}
              </span>
            </div>
            <div>Checked {formatTimestamp(verification.checkedAt)}</div>
          </div>
        </div>

        {verificationIssues.length > 0 && (
          <div className="rounded-lg border border-[#F07167]/50 bg-[#0B1012] p-3 space-y-1.5 text-[11px] font-mono text-[#F07167]">
            {verificationIssues.slice(0, 5).map((issue, idx) => (
              <div key={`${issue.recordId}-${issue.code}-${idx}`}>
                · {issue.message}
              </div>
            ))}
            {verificationIssues.length > 5 && (
              <div className="text-[#A3B1AC]">
                … and {verificationIssues.length - 5} more issue(s).
              </div>
            )}
          </div>
        )}
      </div>

      {/* Filter & Sub-Tabs */}
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setTab('evidence')}
            className={`px-3 py-1.5 rounded text-xs font-medium ${
              tab === 'evidence'
                ? 'bg-[#182326] text-[#E99A65] border border-[#E99A65]/50'
                : 'border border-[#293638] text-[#A3B1AC]'
            }`}
          >
            Evidence Records ({evidence.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('audit')}
            className={`px-3 py-1.5 rounded text-xs font-medium ${
              tab === 'audit'
                ? 'bg-[#182326] text-[#E99A65] border border-[#E99A65]/50'
                : 'border border-[#293638] text-[#A3B1AC]'
            }`}
          >
            Append-Only Audit Log ({auditLogs.length})
          </button>
        </div>

        {tab === 'evidence' && (
          <div className="flex flex-wrap items-center gap-2.5 flex-1 max-w-xl justify-end">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-[#A3B1AC] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter evidence by summary, system, or ID..."
                aria-label="Filter evidence records"
                className="w-full pl-9 pr-3 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
              />
            </div>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              aria-label="Filter evidence category"
              className="px-2.5 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
            >
              <option value="all">All Categories</option>
              <option value="observation">Observations</option>
              <option value="pathspec_run">PathSpec Runs</option>
              <option value="simulation">Simulations</option>
              <option value="remediation">Remediations</option>
            </select>
          </div>
        )}
      </div>

      {tab === 'evidence' ? (
        filteredEvidence.length === 0 ? (
          <div className="rounded-xl border border-[#293638] bg-[#11191B] p-8 text-center space-y-2">
            <div className="text-sm font-medium text-[#E9E7DF]">
              No evidence records match the active filters
            </div>
            <p className="text-xs text-[#A3B1AC]">
              Try a broader search term or reset the category filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setCategoryFilter('all');
              }}
              className="mt-2 px-3 py-1.5 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold"
            >
              Clear Filters
            </button>
          </div>
        ) : (
          <div className="rounded-xl border border-[#293638] bg-[#11191B] divide-y divide-[#293638]/70">
            {filteredEvidence.map((ev) => (
              <button
                key={ev.id}
                type="button"
                onClick={() => setSelectedEvidence(ev)}
                className="w-full text-left p-4 hover:bg-[#182326] transition-colors space-y-1.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono">
                  <span className="text-[#86C7CF]">
                    {ev.id} · {ev.category} · {ev.sourceSystem}
                  </span>
                  <span
                    className="text-[#BCE4D3] inline-flex items-center gap-1"
                    title={ev.hash}
                  >
                    <CheckCircle2 className="w-3 h-3 shrink-0" />
                    {ev.hash.length > 24 ? `${ev.hash.slice(0, 24)}…` : ev.hash}
                  </span>
                </div>
                <div className="text-xs text-[#E9E7DF]">{ev.summary}</div>
                <div className="text-[11px] font-mono text-[#A3B1AC]">
                  Related: {ev.relatedEntityId} · Confidence: {ev.confidence} · Redaction:{' '}
                  {ev.redactionStatus}
                </div>
              </button>
            ))}
          </div>
        )
      ) : (
        <div className="rounded-xl border border-[#293638] bg-[#11191B] divide-y divide-[#293638]/70">
          {auditLogs.map((log) => (
            <div key={log.id} className="p-4 space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                <span className="text-[#E99A65]">
                  {log.action} · {log.targetId}
                </span>
                <span className="text-[#A3B1AC] break-all" title={`${log.prevHash} → ${log.hash}`}>
                  {log.prevHash.slice(0, 12)}… → {log.hash.slice(0, 20)}…
                </span>
              </div>
              <div className="text-[#E9E7DF]">{log.details}</div>
              <div className="text-[11px] font-mono text-[#A3B1AC]">
                Actor: {log.actor} ({log.role}) · {formatTimestamp(log.timestamp)}
              </div>
            </div>
          ))}
        </div>
      )}

      <DetailDrawer
        open={Boolean(selectedEvidence)}
        onClose={() => setSelectedEvidence(null)}
        title={`Evidence Record · ${selectedEvidence?.id ?? ''}`}
        subtitle={selectedEvidence?.sourceSystem}
      >
        {selectedEvidence && (
          <div className="space-y-4 text-xs">
            <div className="rounded border border-[#293638] bg-[#0B1012] p-3 font-mono space-y-1.5">
              <div className="flex justify-between gap-3">
                <span className="text-[#A3B1AC]">Digest Hash</span>
                <span className="text-[#BCE4D3] break-all text-right">
                  {selectedEvidence.hash}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#A3B1AC]">Previous Hash</span>
                <span className="text-[#E9E7DF] break-all text-right">
                  {selectedEvidence.prevHash}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#A3B1AC]">Snapshot ID</span>
                <span className="text-[#E9E7DF]">{selectedEvidence.snapshotId}</span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#A3B1AC]">Source Object</span>
                <span className="text-[#86C7CF] break-all text-right">
                  {selectedEvidence.sourceObjectId}
                </span>
              </div>
              <div className="flex justify-between gap-3">
                <span className="text-[#A3B1AC]">Collected</span>
                <span className="text-[#E9E7DF]">
                  {formatTimestamp(selectedEvidence.collectedAt)}
                </span>
              </div>
            </div>
            <div className="space-y-1">
              <div className="font-medium text-[#E9E7DF]">Normalized Summary</div>
              <p className="text-[#A3B1AC] leading-relaxed">
                {selectedEvidence.summary}
              </p>
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
};
