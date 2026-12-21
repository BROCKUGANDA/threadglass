import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Loader2,
  PlugZap,
  RefreshCw,
  Upload,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { friendlyErrorMessage } from '../components/ui';

const SAMPLE_IMPORT_BUNDLE = {
  sourceName: 'Custom Partner MCP Discovery',
  identities: [
    {
      id: 'agent-finance-reconciler',
      displayName: 'Finance Reconciliation Copilot',
      category: 'ai_agent',
      provider: 'Internal Agent Mesh',
      owner: 'Finance Ops',
      environment: 'production',
      privilegeLevel: 'elevated',
    },
  ],
  edges: [
    {
      id: 'edge-imported-fin-1',
      source: 'agent-finance-reconciler',
      target: 'prod-customer-ledger',
      type: 'READS',
      permissionScope: 'rds:Select(invoices)',
      environment: 'production',
    },
  ],
};

export const IntegrationsView: React.FC = () => {
  const { integrations, toggleConnectorSync, importJsonBundle, navigate } =
    useWorkspace();

  const [categoryFilter, setCategoryFilter] = useState('all');
  const [jsonInput, setJsonInput] = useState(
    JSON.stringify(SAMPLE_IMPORT_BUNDLE, null, 2),
  );
  const [importing, setImporting] = useState(false);
  const [importFeedback, setImportFeedback] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  const filtered = integrations.filter(
    (c) => categoryFilter === 'all' || c.category === categoryFilter,
  );

  const handleImportSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setImporting(true);
    setImportFeedback(null);
    try {
      const parsed = JSON.parse(jsonInput);
      const res = await importJsonBundle(parsed);
      setImportFeedback({ ok: res.ok, message: res.message });
    } catch (err) {
      setImportFeedback({
        ok: false,
        message: friendlyErrorMessage(err, 'Invalid JSON payload.'),
      });
    } finally {
      if (mountedRef.current) setImporting(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-sm font-display font-semibold text-[#E9E7DF]">
            Identity & Telemetry Connectors (7 Categories)
          </h2>
          <p className="text-xs text-[#A3B1AC]">
            Demonstration adapters mirror real permission ingestion scopes. Degraded connectors flag partial coverage instead of fabricating health.
          </p>
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter connector category"
          className="px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
        >
          <option value="all">All Categories ({integrations.length})</option>
          <option value="Identity Providers">Identity Providers</option>
          <option value="Cloud Platforms">Cloud Platforms</option>
          <option value="SaaS Applications">SaaS Applications</option>
          <option value="Development Platforms">Development Platforms</option>
          <option value="AI Agent Frameworks">AI Agent Frameworks</option>
          <option value="MCP Ecosystems">MCP Ecosystems</option>
          <option value="SIEM & Monitoring">SIEM & Monitoring</option>
        </select>
      </div>

      {/* Connector Cards */}
      <div className="grid md:grid-cols-2 xl:grid-cols-3 gap-4">
        {filtered.map((conn) => (
          <div
            key={conn.id}
            className={`rounded-xl border p-4 space-y-3 bg-[#11191B] ${
              conn.status === 'degraded'
                ? 'border-[#E8BF73]/70'
                : 'border-[#293638]'
            }`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-[11px] font-mono text-[#86C7CF]">
                  {conn.category}
                </div>
                <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
                  {conn.name}
                </h3>
              </div>
              {conn.status === 'connected' ? (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#BCE4D3]">
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  Connected
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 font-mono text-[11px] text-[#E8BF73]">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Degraded
                </span>
              )}
            </div>

            {conn.errorMessage && (
              <div className="rounded border border-[#E8BF73]/50 bg-[#0B1012] p-2.5 text-[11px] text-[#E8BF73]">
                {conn.errorMessage}
              </div>
            )}

            <div className="text-xs space-y-1">
              <div className="flex justify-between">
                <span className="text-[#A3B1AC]">Coverage</span>
                <span className="font-mono text-[#E9E7DF]">
                  {conn.coveragePct}% · {conn.recordsSynced} records
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-[#A3B1AC]">Required Scopes</span>
                <span className="font-mono text-[11px] text-[#A3B1AC] truncate max-w-[190px]">
                  {conn.requiredPermissions.join(', ')}
                </span>
              </div>
            </div>

            <button
              type="button"
              onClick={() => toggleConnectorSync(conn.id)}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#E99A65]"
            >
              <RefreshCw className="w-3.5 h-3.5 text-[#E99A65]" />
              {conn.status === 'degraded'
                ? 'Re-authenticate & Repair Sync'
                : 'Refresh Snapshot'}
            </button>
          </div>
        ))}
      </div>

      {/* Working JSON Snapshot Ingestion Adapter */}
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-mono text-[#E99A65]">
              <PlugZap className="w-4 h-4" />
              Live JSON Integration Ingestion Adapter (POST /api/v1/integrations/import)
            </div>
            <p className="text-xs text-[#A3B1AC] mt-0.5">
              Submit validated JSON identity & permission bundles to project new nodes and edges directly into the Thread Map and PathSpec engine.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('thread-map')}
            className="text-xs text-[#86C7CF] hover:underline"
          >
            View Projected Graph in Thread Map →
          </button>
        </div>

        <form onSubmit={handleImportSubmit} className="space-y-3">
          <textarea
            value={jsonInput}
            onChange={(e) => setJsonInput(e.target.value)}
            rows={10}
            spellCheck={false}
            aria-label="JSON integration payload"
            className="w-full rounded-lg border border-[#293638] bg-[#0B1012] p-3 font-mono text-xs text-[#E9E7DF]"
          />
          <div className="flex flex-wrap items-center justify-between gap-3">
            {importFeedback && (
              <span
                role="status"
                className={`text-xs font-mono ${
                  importFeedback.ok ? 'text-[#BCE4D3]' : 'text-[#F07167]'
                }`}
              >
                {importFeedback.ok ? 'PASS · ' : 'BLOCKED · '}
                {importFeedback.message}
              </span>
            )}
            <button
              type="submit"
              disabled={importing}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] ml-auto"
            >
              {!importing && <Upload className="w-3.5 h-3.5" />}
              {importing ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Projecting Snapshot…
                </>
              ) : (
                <>
                  <Upload className="w-3.5 h-3.5" />
                  Project Snapshot to Graph
                </>
              )}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
