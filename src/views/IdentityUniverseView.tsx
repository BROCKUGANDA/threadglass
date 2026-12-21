import React, { useMemo, useState } from 'react';
import {
  Download,
  GitBranch,
  LayoutGrid,
  List,
  Network,
  Search,
  Sparkles,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { calculateNodeRisk } from '../engine/risk';
import { rowsToCsvWithBom } from '../engine/export';
import { DetailDrawer, SeverityLabel } from '../components/ui';
import { GraphNode } from '../engine/types';

export const IdentityUniverseView: React.FC = () => {
  const { nodes, edges, navigate, openAnalystWithPrompt, hasPermission } =
    useWorkspace();
  const canExport = hasPermission('export_reports');

  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('all');
  const [hygieneFilter, setHygieneFilter] = useState<
    'all' | 'unowned' | 'stale' | 'high_risk'
  >('all');
  const [viewMode, setViewMode] = useState<'table' | 'cards'>('table');
  const [inspectedNode, setInspectedNode] = useState<GraphNode | null>(null);

  const enriched = useMemo(() => {
    return nodes
      .filter((n) => n.kind === 'identity')
      .map((n) => ({
        node: n,
        risk: calculateNodeRisk(n, edges),
        degree: edges.filter((e) => e.source === n.id || e.target === n.id).length,
      }))
      .sort((a, b) => b.risk.totalScore - a.risk.totalScore);
  }, [nodes, edges]);

  const filtered = useMemo(() => {
    return enriched.filter(({ node, risk }) => {
      if (categoryFilter !== 'all' && node.category !== categoryFilter) {
        return false;
      }
      if (hygieneFilter === 'unowned' && node.owner !== null) return false;
      if (
        hygieneFilter === 'stale' &&
        node.accountState !== 'stale' &&
        node.accountState !== 'orphaned'
      ) {
        return false;
      }
      if (hygieneFilter === 'high_risk' && risk.totalScore < 65) return false;
      if (search.trim()) {
        const q = search.toLowerCase();
        return (
          node.displayName.toLowerCase().includes(q) ||
          node.id.toLowerCase().includes(q) ||
          node.provider.toLowerCase().includes(q) ||
          (node.owner ?? 'unowned').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [enriched, categoryFilter, hygieneFilter, search]);

  const exportCsv = () => {
    const rows: Array<Array<unknown>> = [
      ['id', 'displayName', 'category', 'provider', 'owner', 'environment', 'state', 'privilegeLevel', 'riskScore'],
      ...filtered.map(({ node, risk }) => [
        node.id,
        node.displayName,
        node.category,
        node.provider,
        node.owner ?? 'Unowned',
        node.environment,
        node.accountState,
        node.privilegeLevel,
        risk.totalScore,
      ]),
    ];
    const blob = new Blob([rowsToCsvWithBom(rows)], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'threadglass-identity-universe.csv';
    a.click();
    URL.revokeObjectURL(url);
  };

  const inspectedRisk = inspectedNode
    ? calculateNodeRisk(inspectedNode, edges)
    : null;
  const inspectedEdges = inspectedNode
    ? edges.filter(
        (e) => e.source === inspectedNode.id || e.target === inspectedNode.id,
      )
    : [];

  return (
    <div className="space-y-4">
      {/* Toolbar */}
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4 flex flex-wrap items-center gap-3">
        <div className="relative flex-1 min-w-[220px]">
          <Search className="w-3.5 h-3.5 text-[#A3B1AC] absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search humans, AI agents, MCP servers, service accounts..."
            aria-label="Search identity universe"
            className="w-full pl-9 pr-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] focus:outline-none focus:border-[#E99A65]"
          />
        </div>

        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value)}
          aria-label="Filter identity category"
          className="px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
        >
          <option value="all">All Types ({enriched.length})</option>
          <option value="human">Human</option>
          <option value="privileged">Privileged</option>
          <option value="ai_agent">AI Agent</option>
          <option value="agent_sub">Sub-Agent</option>
          <option value="mcp_server">MCP Server</option>
          <option value="service">Service Account</option>
          <option value="workload">Workload</option>
          <option value="oauth_app">OAuth App</option>
          <option value="api_token">API Token</option>
          <option value="external">External</option>
        </select>

        <select
          value={hygieneFilter}
          onChange={(e) =>
            setHygieneFilter(
              e.target.value as 'all' | 'unowned' | 'stale' | 'high_risk',
            )
          }
          aria-label="Filter hygiene risk"
          className="px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
        >
          <option value="all">All Hygiene States</option>
          <option value="unowned">Unowned Identities</option>
          <option value="stale">Stale or Orphaned</option>
          <option value="high_risk">High / Critical Risk</option>
        </select>

        <div className="flex items-center border border-[#293638] rounded-md overflow-hidden">
          <button
            type="button"
            onClick={() => setViewMode('table')}
            aria-label="Table view"
            className={`p-2 ${
              viewMode === 'table'
                ? 'bg-[#182326] text-[#E99A65]'
                : 'bg-[#0B1012] text-[#A3B1AC]'
            }`}
          >
            <List className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => setViewMode('cards')}
            aria-label="Card view"
            className={`p-2 ${
              viewMode === 'cards'
                ? 'bg-[#182326] text-[#E99A65]'
                : 'bg-[#0B1012] text-[#A3B1AC]'
            }`}
          >
            <LayoutGrid className="w-3.5 h-3.5" />
          </button>
        </div>

        <button
          type="button"
          onClick={exportCsv}
          disabled={!canExport}
          title={!canExport ? 'Role lacks export permission' : 'Export identity universe CSV'}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#86C7CF] disabled:opacity-40"
        >
          <Download className="w-3.5 h-3.5 text-[#86C7CF]" />
          Export CSV
        </button>
      </div>

      {/* Table or Card Grid */}
      {filtered.length === 0 ? (
        <div className="rounded-xl border border-[#293638] bg-[#11191B] p-8 text-center space-y-2">
          <div className="text-sm font-medium text-[#E9E7DF]">
            No identities match the current filters
          </div>
          <p className="text-xs text-[#A3B1AC]">
            Adjust the search, category, or hygiene filter to widen the results.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearch('');
              setCategoryFilter('all');
              setHygieneFilter('all');
            }}
            className="mt-2 px-3 py-1.5 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold"
          >
            Clear Filters
          </button>
        </div>
      ) : viewMode === 'table' ? (
        <div className="rounded-xl border border-[#293638] bg-[#11191B] overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-[#293638] bg-[#0B1012] text-[#A3B1AC] font-mono uppercase text-[11px]">
                <tr>
                  <th scope="col" className="py-3 px-4">Identity</th>
                  <th scope="col" className="py-3 px-4">Type</th>
                  <th scope="col" className="py-3 px-4">Provider</th>
                  <th scope="col" className="py-3 px-4">Owner</th>
                  <th scope="col" className="py-3 px-4">State</th>
                  <th scope="col" className="py-3 px-4">Edges</th>
                  <th scope="col" className="py-3 px-4">Risk</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#293638]/70">
                {filtered.map(({ node, risk, degree }) => (
                  <tr
                    key={node.id}
                    tabIndex={0}
                    aria-label={`Inspect ${node.displayName}`}
                    onClick={() => setInspectedNode(node)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' || e.key === ' ') {
                        e.preventDefault();
                        setInspectedNode(node);
                      }
                    }}
                    className="hover:bg-[#182326] focus:bg-[#182326] focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#E99A65] cursor-pointer transition-colors"
                  >
                    <td className="py-3 px-4">
                      <div className="font-medium text-[#E9E7DF]">
                        {node.displayName}
                      </div>
                      <div className="font-mono text-[11px] text-[#A3B1AC]">
                        {node.id}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[#86C7CF]">
                      {node.category}
                    </td>
                    <td className="py-3 px-4 text-[#A3B1AC]">{node.provider}</td>
                    <td className="py-3 px-4">
                      <span
                        className={
                          node.owner ? 'text-[#E9E7DF]' : 'text-[#F07167] font-mono'
                        }
                      >
                        {node.owner ?? 'Unowned'}
                      </span>
                    </td>
                    <td className="py-3 px-4 font-mono text-[#E9E7DF]">
                      {node.accountState} · {node.environment}
                    </td>
                    <td className="py-3 px-4 font-mono text-[#A3B1AC]">
                      {degree}
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-2">
                        <SeverityLabel severity={risk.severity} />
                        <span className="font-mono text-[#A3B1AC]">
                          {risk.totalScore}
                        </span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {filtered.map(({ node, risk, degree }) => (
            <button
              key={node.id}
              type="button"
              onClick={() => setInspectedNode(node)}
              className="text-left rounded-xl border border-[#293638] bg-[#11191B] p-4 hover:border-[#E99A65]/60 transition-colors space-y-2.5"
            >
              <div className="flex items-center justify-between">
                <span className="font-mono text-[11px] text-[#86C7CF]">
                  {node.category}
                </span>
                <SeverityLabel severity={risk.severity} />
              </div>
              <div>
                <div className="text-sm font-display font-semibold text-[#E9E7DF]">
                  {node.displayName}
                </div>
                <div className="text-[11px] font-mono text-[#A3B1AC]">
                  {node.id}
                </div>
              </div>
              <div className="text-xs text-[#A3B1AC] flex justify-between pt-2 border-t border-[#293638]">
                <span>{node.owner ?? 'Unowned'}</span>
                <span className="font-mono">{degree} edges · {risk.totalScore}</span>
              </div>
            </button>
          ))}
        </div>
      )}

      {/* Inspector Drawer */}
      <DetailDrawer
        open={Boolean(inspectedNode)}
        onClose={() => setInspectedNode(null)}
        title={inspectedNode?.displayName ?? ''}
        subtitle={
          inspectedNode
            ? `${inspectedNode.id} · ${inspectedNode.provider} · ${inspectedNode.environment}`
            : ''
        }
      >
        {inspectedNode && inspectedRisk && (
          <div className="space-y-5 text-xs">
            <div className="flex items-center justify-between border-b border-[#293638] pb-3">
              <SeverityLabel severity={inspectedRisk.severity} />
              <span className="font-mono text-[#E99A65] font-semibold">
                Risk Score: {inspectedRisk.totalScore} / 100
              </span>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <div className="rounded border border-[#293638] bg-[#0B1012] p-3">
                <div className="text-[#A3B1AC]">Account State</div>
                <div className="mt-1 font-mono text-[#E9E7DF]">
                  {inspectedNode.accountState}
                </div>
              </div>
              <div className="rounded border border-[#293638] bg-[#0B1012] p-3">
                <div className="text-[#A3B1AC]">Owner</div>
                <div className="mt-1 font-mono text-[#E9E7DF]">
                  {inspectedNode.owner ?? 'Unowned'}
                </div>
              </div>
            </div>

            {inspectedNode.credentialMeta && (
              <div className="rounded border border-[#E8BF73]/50 bg-[#0B1012] p-3 font-mono text-[#E8BF73]">
                Credential Metadata: {inspectedNode.credentialMeta}
              </div>
            )}

            <div className="space-y-1.5">
              <div className="font-medium text-[#E9E7DF]">
                Permissions ({inspectedNode.permissions.length})
              </div>
              <div className="rounded border border-[#293638] bg-[#0B1012] p-3 font-mono space-y-1 text-[#A3B1AC]">
                {inspectedNode.permissions.map((p) => (
                  <div key={p}>· {p}</div>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="font-medium text-[#E9E7DF]">
                Connected Relationships ({inspectedEdges.length})
              </div>
              <div className="rounded border border-[#293638] bg-[#0B1012] divide-y divide-[#293638]/60">
                {inspectedEdges.map((ed) => (
                  <div key={ed.id} className="p-2.5 space-y-0.5">
                    <div className="font-mono text-[#E9E7DF]">
                      {ed.source} —{ed.type}→ {ed.target}
                    </div>
                    <div className="text-[11px] font-mono text-[#A3B1AC]">
                      {ed.permissionScope} · {ed.confidence}
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-2 pt-3 border-t border-[#293638]">
              <button
                type="button"
                onClick={() => {
                  const id = inspectedNode.id;
                  setInspectedNode(null);
                  navigate('thread-map', { focusNodeId: id });
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-[#E9E7DF] hover:border-[#86C7CF]"
              >
                <Network className="w-3.5 h-3.5 text-[#86C7CF]" />
                Trace in Thread Map
              </button>
              <button
                type="button"
                onClick={() => {
                  const id = inspectedNode.id;
                  setInspectedNode(null);
                  navigate('counterfactual', { focusNodeId: id });
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#E99A65] text-[#0B1012] font-semibold"
              >
                <GitBranch className="w-3.5 h-3.5" />
                Simulate Compromise
              </button>
              <button
                type="button"
                onClick={() => {
                  const n = inspectedNode;
                  setInspectedNode(null);
                  openAnalystWithPrompt(
                    `Inspect security exposure and over-privilege risk for ${n.displayName} (${n.id}).`,
                    n.id,
                  );
                }}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#293638] bg-[#182326] text-[#E99A65]"
              >
                <Sparkles className="w-3.5 h-3.5" />
                Ask Analyst
              </button>
            </div>
          </div>
        )}
      </DetailDrawer>
    </div>
  );
};
