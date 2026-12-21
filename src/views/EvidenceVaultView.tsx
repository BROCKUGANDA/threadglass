import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  Lock,
  Search,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { DetailDrawer, formatTimestamp } from '../components/ui';
import { EvidenceRecord } from '../engine/types';

export const EvidenceVaultView: React.FC = () => {
  const { evidence, auditLogs } = useWorkspace();
  const [tab, setTab] = useState<'evidence' | 'audit'>('evidence');
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [selectedEvidence, setSelectedEvidence] =
    useState<EvidenceRecord | null>(null);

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

  const exportVaultJson = () => {
    const payload = {
      exportedAt: new Date().toISOString(),
      integrityModel: 'local-hash-chained-tamper-evidence',
      evidence: filteredEvidence,
      auditLogs,
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'threadglass-evidence-vault.json';
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-4">
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="inline-flex items-center gap-2 text-xs font-mono text-[#BCE4D3]">
            <Lock className="w-3.5 h-3.5" />
            Local Hash-Chained Tamper-Evident Store
          </div>
          <p className="text-xs text-[#A3B1AC]">
            Links every PathSpec run, simulation, and snapshot observation via deterministic prevHash → hash digests (local tamper-evidence, not external ledger certification).
          </p>
        </div>

        <button
          type="button"
          onClick={exportVaultJson}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#86C7CF] shrink-0"
        >
          <Download className="w-3.5 h-3.5 text-[#86C7CF]" />
          Export Vault JSON
        </button>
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
          <div className="flex flex-wrap items-center gap-2.5 flex-1 max-w-xl">
            <div className="relative flex-1 min-w-[180px]">
              <Search className="w-3.5 h-3.5 text-[#A3B1AC] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Filter evidence by summary, system, or ID..."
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
                <span className="text-[#BCE4D3] inline-flex items-center gap-1">
                  <CheckCircle2 className="w-3 h-3" />
                  {ev.hash}
                </span>
              </div>
              <div className="text-xs text-[#E9E7DF]">{ev.summary}</div>
              <div className="text-[11px] font-mono text-[#A3B1AC]">
                Related: {ev.relatedEntityId} · Confidence: {ev.confidence} · Redaction: {ev.redactionStatus}
              </div>
            </button>
          ))}
        </div>
      ) : (
        <div className="rounded-xl border border-[#293638] bg-[#11191B] divide-y divide-[#293638]/70">
          {auditLogs.map((log) => (
            <div key={log.id} className="p-4 space-y-1.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2 font-mono">
                <span className="text-[#E99A65]">
                  {log.action} · {log.targetId}
                </span>
                <span className="text-[#A3B1AC]">
                  {log.prevHash.slice(0, 10)} → {log.hash}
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
              <div className="flex justify-between">
                <span className="text-[#A3B1AC]">Digest Hash</span>
                <span className="text-[#BCE4D3]">{selectedEvidence.hash}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A3B1AC]">Previous Hash</span>
                <span className="text-[#E9E7DF]">{selectedEvidence.prevHash}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A3B1AC]">Snapshot ID</span>
                <span className="text-[#E9E7DF]">{selectedEvidence.snapshotId}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A3B1AC]">Source Object</span>
                <span className="text-[#86C7CF]">
                  {selectedEvidence.sourceObjectId}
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
