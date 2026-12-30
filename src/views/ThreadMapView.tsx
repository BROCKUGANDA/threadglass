import React, { useEffect, useMemo, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MiniMap,
  Handle,
  Position,
  MarkerType,
  type Node,
  type Edge,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  AlertTriangle,
  Crosshair,
  Eye,
  GitBranch,
  Search,
  ShieldOff,
  Sparkles,
  Wrench,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { findBoundedPaths } from '../engine/graph';
import { calculateNodeRisk } from '../engine/risk';
import { EdgeType, GraphEdge, GraphNode } from '../engine/types';
import { EmptyState, formatDateOnly, SeverityLabel } from '../components/ui';

interface CartographyNodeData extends Record<string, unknown> {
  graphNode: GraphNode;
  highlighted: boolean;
  dimmed: boolean;
  isSelected: boolean;
}

const CATEGORY_COLORS: Record<string, string> = {
  human: '#86C7CF',
  privileged: '#86C7CF',
  external: '#E8BF73',
  ai_agent: '#E99A65',
  agent_sub: '#E99A65',
  oauth_app: '#86C7CF',
  mcp_server: '#E8BF73',
  service: '#F07167',
  workload: '#86C7CF',
  api_token: '#E8BF73',
  database: '#F07167',
  secret_vault: '#F07167',
  admin_console: '#F07167',
  repository: '#E99A65',
  analytics_mart: '#BCE4D3',
  saas_app: '#86C7CF',
  cloud_storage: '#86C7CF',
  api_gateway: '#86C7CF',
};

const CartographyNode: React.FC<NodeProps<Node<CartographyNodeData>>> = ({
  data,
}) => {
  const { graphNode, highlighted, dimmed, isSelected } = data;
  const accent = CATEGORY_COLORS[graphNode.category] ?? '#86C7CF';

  return (
    <div
      className={`w-[218px] rounded-lg border px-3 py-2.5 transition-all bg-[#11191B] ${
        isSelected
          ? 'border-[#E99A65] ring-2 ring-[#E99A65]/40'
          : highlighted
            ? 'border-[#F07167]'
            : 'border-[#293638]'
      } ${dimmed ? 'opacity-30' : 'opacity-100'}`}
    >
      <Handle
        type="target"
        position={Position.Left}
        className="!w-2 !h-2 !bg-[#293638] !border-[#86C7CF]"
      />
      <div className="flex items-center justify-between gap-2">
        <span
          className="text-[10px] font-mono uppercase tracking-wider truncate"
          style={{ color: accent }}
        >
          {graphNode.category.replace('_', ' ')}
        </span>
        <span className="text-[10px] font-mono text-[#A3B1AC] shrink-0">
          {graphNode.environment}
        </span>
      </div>
      <div className="mt-1 text-xs font-display font-semibold text-[#E9E7DF] truncate">
        {graphNode.displayName}
      </div>
      <div className="mt-1.5 flex items-center justify-between gap-2 text-[10px] text-[#A3B1AC]">
        <span className="truncate">
          {graphNode.owner ? graphNode.owner : 'Unowned'}
        </span>
        <span className="font-mono shrink-0">
          {graphNode.kind === 'resource'
            ? graphNode.sensitivity ?? 'internal'
            : graphNode.accountState}
        </span>
      </div>
      <Handle
        type="source"
        position={Position.Right}
        className="!w-2 !h-2 !bg-[#293638] !border-[#E99A65]"
      />
    </div>
  );
};

const nodeTypes = { cartography: CartographyNode };

function getColumnForNode(node: GraphNode): number {
  if (
    node.category === 'human' ||
    node.category === 'privileged' ||
    node.category === 'external'
  ) {
    return 0;
  }
  if (
    node.category === 'ai_agent' ||
    node.category === 'agent_sub' ||
    node.category === 'oauth_app'
  ) {
    return 1;
  }
  if (node.kind === 'identity') {
    return 2;
  }
  return 3;
}

export const ThreadMapView: React.FC = () => {
  const {
    nodes,
    edges,
    mitigatedEdgeIds,
    selectedNodeId,
    setSelectedNodeId,
    toggleMitigatedEdge,
    navigate,
    openAnalystWithPrompt,
    createRemediationDraft,
  } = useWorkspace();

  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [edgeTypeFilter, setEdgeTypeFilter] = useState<EdgeType | 'all'>('all');
  const [focusNeighborhood, setFocusNeighborhood] = useState(false);
  const [traceOnlyFocus, setTraceOnlyFocus] = useState(false);
  const [traceSource, setTraceSource] = useState<string>('maya-chen-analyst');
  const [traceTarget, setTraceTarget] = useState<string>('prod-customer-ledger');
  const [traceActive, setTraceActive] = useState<boolean>(true);
  const [selectedEdgeId, setSelectedEdgeId] = useState<string | null>(null);

  // Any filter actively narrowing the universe (search, category, edge type,
  // neighborhood, traced-chain isolation). Empty when the workspace itself is empty.
  const filtersActive =
    searchQuery.trim() !== '' ||
    categoryFilter !== 'all' ||
    edgeTypeFilter !== 'all' ||
    focusNeighborhood ||
    traceOnlyFocus;

  const resetFilters = () => {
    setSearchQuery('');
    setCategoryFilter('all');
    setEdgeTypeFilter('all');
    setFocusNeighborhood(false);
    setTraceOnlyFocus(false);
    setTraceActive(true);
  };

  useEffect(() => {
    if (selectedNodeId && !nodes.some((n) => n.id === selectedNodeId)) {
      setSelectedNodeId(null);
    }
  }, [selectedNodeId, nodes, setSelectedNodeId]);

  const tracedPathResult = useMemo(() => {
    if (!traceActive || !traceSource || !traceTarget) return null;
    const activeEdges = edges.filter((e) => !mitigatedEdgeIds.includes(e.id));
    const { paths } = findBoundedPaths(traceSource, traceTarget, nodes, activeEdges, {
      maxHops: 8,
      maxPaths: 5,
    });
    return paths[0] ?? null;
  }, [traceActive, traceSource, traceTarget, nodes, edges, mitigatedEdgeIds]);

  const highlightedNodeSet = useMemo(() => {
    if (tracedPathResult) return new Set(tracedPathResult.nodeIds);
    return new Set<string>();
  }, [tracedPathResult]);

  const highlightedEdgeSet = useMemo(() => {
    if (tracedPathResult) return new Set(tracedPathResult.edgeIds);
    return new Set<string>();
  }, [tracedPathResult]);

  const visibleNodes = useMemo(() => {
    let list = nodes;
    if (traceOnlyFocus && highlightedNodeSet.size > 0) {
      const scope = new Set<string>(highlightedNodeSet);
      for (const e of edges) {
        if (highlightedNodeSet.has(e.source) && e.isLegitimateRequired) {
          scope.add(e.target);
        }
      }
      list = list.filter((n) => scope.has(n.id));
    }
    if (categoryFilter !== 'all') {
      list = list.filter((n) => n.category === categoryFilter);
    }
    if (focusNeighborhood && selectedNodeId) {
      const neighbors = new Set<string>([selectedNodeId]);
      for (const e of edges) {
        if (e.source === selectedNodeId) neighbors.add(e.target);
        if (e.target === selectedNodeId) neighbors.add(e.source);
      }
      list = list.filter((n) => neighbors.has(n.id));
    }
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase();
      const matched = new Set(
        list
          .filter(
            (n) =>
              n.displayName.toLowerCase().includes(q) ||
              n.id.toLowerCase().includes(q) ||
              (n.owner ?? '').toLowerCase().includes(q),
          )
          .map((n) => n.id),
      );
      // Keep direct neighbors so graph stays legible
      for (const e of edges) {
        if (matched.has(e.source)) matched.add(e.target);
        if (matched.has(e.target)) matched.add(e.source);
      }
      list = list.filter((n) => matched.has(n.id));
    }
    return list;
  }, [
    nodes,
    edges,
    traceOnlyFocus,
    highlightedNodeSet,
    categoryFilter,
    focusNeighborhood,
    selectedNodeId,
    searchQuery,
  ]);

  const flowNodes: Node<CartographyNodeData>[] = useMemo(() => {
    const colBuckets: Record<number, GraphNode[]> = { 0: [], 1: [], 2: [], 3: [] };
    for (const n of visibleNodes) {
      colBuckets[getColumnForNode(n)].push(n);
    }
    const result: Node<CartographyNodeData>[] = [];
    const colX = [30, 340, 650, 960];

    for (let col = 0; col < 4; col++) {
      const bucket = colBuckets[col];
      bucket.forEach((n, idx) => {
        const isHighlighted = highlightedNodeSet.has(n.id);
        const dimmed =
          traceActive && highlightedNodeSet.size > 0 && !isHighlighted;
        result.push({
          id: n.id,
          type: 'cartography',
          position: { x: colX[col], y: 30 + idx * 108 },
          data: {
            graphNode: n,
            highlighted: isHighlighted,
            dimmed,
            isSelected: selectedNodeId === n.id,
          },
        });
      });
    }
    return result;
  }, [visibleNodes, highlightedNodeSet, traceActive, selectedNodeId]);

  const flowEdges: Edge[] = useMemo(() => {
    const visibleNodeIds = new Set(visibleNodes.map((n) => n.id));
    return edges
      .filter((e) => visibleNodeIds.has(e.source) && visibleNodeIds.has(e.target))
      .filter((e) => edgeTypeFilter === 'all' || e.type === edgeTypeFilter)
      .map((e) => {
        const isMitigated = mitigatedEdgeIds.includes(e.id);
        const isHighlighted = highlightedEdgeSet.has(e.id);
        const isSelected = selectedEdgeId === e.id;

        const stroke = isMitigated
          ? '#475569'
          : isSelected
            ? '#E99A65'
            : isHighlighted
              ? '#F07167'
              : e.isExpired
                ? '#E8BF73'
                : e.isLegitimateRequired
                  ? '#BCE4D3'
                  : e.confidence === 'inferred'
                    ? '#E99A65'
                    : '#86C7CF';

        return {
          id: e.id,
          source: e.source,
          target: e.target,
          label: isMitigated ? `${e.type} (mitigated)` : e.type,
          animated: isHighlighted && !isMitigated,
          markerEnd: {
            type: MarkerType.ArrowClosed,
            color: stroke,
            width: 14,
            height: 14,
          },
          style: {
            stroke,
            strokeWidth: isHighlighted || isSelected ? 2.4 : 1.3,
            strokeDasharray:
              isMitigated || e.confidence === 'inferred' ? '5 4' : undefined,
            opacity:
              traceActive && highlightedEdgeSet.size > 0 && !isHighlighted
                ? 0.22
                : isMitigated
                  ? 0.38
                  : 0.85,
          },
          labelStyle: {
            fill: '#E9E7DF',
            fontSize: 10,
            fontFamily: 'IBM Plex Mono, monospace',
          },
          labelBgStyle: {
            fill: '#0B1012',
            fillOpacity: 0.9,
          },
        };
      });
  }, [
    edges,
    visibleNodes,
    edgeTypeFilter,
    mitigatedEdgeIds,
    highlightedEdgeSet,
    selectedEdgeId,
    traceActive,
  ]);

  const selectedNode = useMemo(
    () => nodes.find((n) => n.id === selectedNodeId) ?? null,
    [nodes, selectedNodeId],
  );
  const selectedEdge: GraphEdge | null = useMemo(
    () => edges.find((e) => e.id === selectedEdgeId) ?? null,
    [edges, selectedEdgeId],
  );
  const selectedNodeRisk = useMemo(
    () => (selectedNode ? calculateNodeRisk(selectedNode, edges) : null),
    [selectedNode, edges],
  );

  const identities = useMemo(
    () => nodes.filter((n) => n.kind === 'identity'),
    [nodes],
  );
  const resources = useMemo(
    () => nodes.filter((n) => n.kind === 'resource'),
    [nodes],
  );

  return (
    <div className="space-y-4">
      {/* Controls & Trace Bar */}
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-3">
          <div className="relative flex-1 min-w-[210px]">
            <Search className="w-3.5 h-3.5 text-[#A3B1AC] absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search node by name, ID, or owner..."
              aria-label="Search graph nodes"
              className="w-full pl-9 pr-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] placeholder-[#A3B1AC] focus:outline-none focus:border-[#E99A65]"
            />
          </div>

          <select
            value={categoryFilter}
            onChange={(e) => setCategoryFilter(e.target.value)}
            aria-label="Filter by node category"
            className="px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
          >
            <option value="all">All Categories ({nodes.length})</option>
            <option value="human">Human Identities</option>
            <option value="privileged">Privileged Users</option>
            <option value="external">External Identities</option>
            <option value="ai_agent">AI Agents</option>
            <option value="agent_sub">Sub-Agents</option>
            <option value="mcp_server">MCP Servers</option>
            <option value="service">Service Accounts</option>
            <option value="workload">Workloads</option>
            <option value="oauth_app">OAuth Apps</option>
            <option value="api_token">API Tokens</option>
            <option value="database">Databases</option>
            <option value="repository">Repositories</option>
            <option value="secret_vault">Secret Vaults</option>
            <option value="cloud_storage">Cloud Storage</option>
            <option value="analytics_mart">Analytics Marts</option>
            <option value="admin_console">Admin Consoles</option>
            <option value="saas_app">SaaS Apps</option>
            <option value="api_gateway">API Gateways</option>
          </select>

          <select
            value={edgeTypeFilter}
            onChange={(e) =>
              setEdgeTypeFilter(e.target.value as EdgeType | 'all')
            }
            aria-label="Filter by relationship type"
            className="px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
          >
            <option value="all">All Edge Types ({edges.length})</option>
            <option value="INVOKES">INVOKES</option>
            <option value="CONNECTS_TO">CONNECTS_TO</option>
            <option value="ASSUMES_ROLE">ASSUMES_ROLE</option>
            <option value="DELEGATES_TO">DELEGATES_TO</option>
            <option value="SPAWNED_BY">SPAWNED_BY</option>
            <option value="TRUSTS">TRUSTS</option>
            <option value="READS">READS</option>
            <option value="WRITES">WRITES</option>
            <option value="ADMINISTERS">ADMINISTERS</option>
            <option value="OWNS">OWNS</option>
            <option value="AUTHENTICATES_TO">AUTHENTICATES_TO</option>
            <option value="CAN_ACCESS">CAN_ACCESS</option>
            <option value="CONTAINS">CONTAINS</option>
          </select>

          <button
            type="button"
            onClick={() => setFocusNeighborhood((v) => !v)}
            disabled={!selectedNodeId}
            className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-md border text-xs font-medium transition-colors ${
              focusNeighborhood && selectedNodeId
                ? 'border-[#E99A65] bg-[#182326] text-[#E99A65]'
                : 'border-[#293638] bg-[#0B1012] text-[#A3B1AC] disabled:opacity-40'
            }`}
          >
            <Eye className="w-3.5 h-3.5" />
            Neighborhood
          </button>
        </div>

        {/* Trace Path Strip */}
        <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#293638] text-xs">
          <span className="font-mono text-[#E99A65] inline-flex items-center gap-1.5">
            <Crosshair className="w-3.5 h-3.5" />
            Path Tracer
          </span>
          <select
            value={traceSource}
            onChange={(e) => {
              setTraceSource(e.target.value);
              setTraceActive(true);
            }}
            aria-label="Trace source identity"
            className="px-2.5 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
          >
            {identities.map((n) => (
              <option key={n.id} value={n.id}>
                {n.displayName}
              </option>
            ))}
          </select>
          <span className="text-[#A3B1AC]">→</span>
          <select
            value={traceTarget}
            onChange={(e) => {
              setTraceTarget(e.target.value);
              setTraceActive(true);
            }}
            aria-label="Trace target resource"
            className="px-2.5 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
          >
            {resources.map((r) => (
              <option key={r.id} value={r.id}>
                {r.displayName}
              </option>
            ))}
          </select>

          <button
            type="button"
            onClick={() => setTraceActive((v) => !v)}
            className={`px-3 py-1.5 rounded border text-xs font-medium ${
              traceActive
                ? 'border-[#F07167]/60 bg-[#182326] text-[#F07167]'
                : 'border-[#293638] bg-[#0B1012] text-[#E9E7DF]'
            }`}
          >
            {traceActive ? 'Clear Highlight' : 'Highlight Path'}
          </button>

          <button
            type="button"
            onClick={() => {
              setTraceActive(true);
              setTraceOnlyFocus((v) => !v);
            }}
            className={`px-3 py-1.5 rounded border text-xs font-medium ${
              traceOnlyFocus
                ? 'border-[#E99A65] bg-[#182326] text-[#E99A65]'
                : 'border-[#293638] bg-[#0B1012] text-[#86C7CF]'
            }`}
          >
            {traceOnlyFocus ? 'Show Full Universe' : 'Isolate Traced Chain'}
          </button>

          {traceActive && (
            <span className="text-xs font-mono text-[#A3B1AC] ml-auto">
              {tracedPathResult
                ? `${tracedPathResult.hops}-hop chain · Risk ${tracedPathResult.risk.totalScore}/100`
                : '0 reachable paths under active mitigations'}
            </span>
          )}
        </div>
      </div>

      {/* Main Graph + Inspector Split */}
      <div className="grid xl:grid-cols-12 gap-4">
        <div className="xl:col-span-8 rounded-xl border border-[#293638] bg-[#0B1012] overflow-hidden">
          <div className="h-[600px] w-full" data-testid="thread-map-canvas">
            {flowNodes.length === 0 ? (
              <div className="h-full flex items-center justify-center p-6">
                <EmptyState
                  title={filtersActive ? 'No identities match filter' : 'No identities to map'}
                  description={
                    filtersActive
                      ? 'Category, search, neighborhood, or traced-chain filters left nothing to map. Clear them to see the full universe.'
                      : 'This workspace has no identities yet.'
                  }
                  actionLabel={filtersActive ? 'Reset filters' : undefined}
                  onAction={filtersActive ? resetFilters : undefined}
                />
              </div>
            ) : (
            <ReactFlow
              key={`${traceOnlyFocus ? 'isolated' : 'full'}-${focusNeighborhood ? 'nbr' : 'all'}-${categoryFilter}-${traceSource}-${traceTarget}`}
              nodes={flowNodes}
              edges={flowEdges}
              nodeTypes={nodeTypes}
              fitView
              fitViewOptions={{ padding: 0.2 }}
              minZoom={0.25}
              maxZoom={1.6}
              onNodeClick={(_evt, node) => {
                setSelectedEdgeId(null);
                setSelectedNodeId(node.id);
              }}
              onEdgeClick={(_evt, edge) => {
                setSelectedNodeId(null);
                setSelectedEdgeId(edge.id);
              }}
            >
              <Background color="#293638" gap={28} size={1} />
              <Controls className="!bg-[#11191B] !border-[#293638] !text-[#E9E7DF]" />
              <MiniMap
                nodeColor="#182326"
                maskColor="rgba(11, 16, 18, 0.78)"
                className="!bg-[#11191B] !border-[#293638]"
              />
            </ReactFlow>
            )}
          </div>
          <div className="border-t border-[#293638] bg-[#11191B] px-4 py-2 flex flex-wrap items-center gap-4 text-[11px] font-mono text-[#A3B1AC]">
            <span className="text-[#F07167]">— Active Attack Chain</span>
            <span className="text-[#BCE4D3]">— Legitimate Required Path</span>
            <span className="text-[#E99A65]">- - Inferred Link</span>
            <span className="text-[#E8BF73]">— Expired Grant Active</span>
          </div>
        </div>

        {/* Right Node / Edge Inspector */}
        <div className="xl:col-span-4 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-5 max-h-[640px] overflow-y-auto">
          {selectedEdge ? (
            <>
              <div className="space-y-1 border-b border-[#293638] pb-3">
                <div className="text-[11px] font-mono uppercase tracking-wider text-[#E99A65]">
                  Edge Inspector · {selectedEdge.type}
                </div>
                <h3 className="text-base font-display font-semibold text-[#E9E7DF]">
                  {selectedEdge.source} → {selectedEdge.target}
                </h3>
                <div className="text-xs font-mono text-[#A3B1AC]">
                  ID: {selectedEdge.id} · Confidence: {selectedEdge.confidence}
                </div>
              </div>

              <div className="space-y-2.5 text-xs">
                <div className="flex justify-between gap-2">
                  <span className="text-[#A3B1AC]">Permission Scope</span>
                  <span className="font-mono text-[#E9E7DF] text-right">
                    {selectedEdge.permissionScope}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#A3B1AC]">Source System</span>
                  <span className="text-[#E9E7DF]">{selectedEdge.sourceSystem}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#A3B1AC]">Evidence Record</span>
                  <span className="font-mono text-[#86C7CF]">
                    {selectedEdge.evidenceId ?? 'Missing'}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-[#A3B1AC]">Required Operational Access</span>
                  <span className="text-[#BCE4D3]">
                    {selectedEdge.isLegitimateRequired ? 'Yes (Protected)' : 'No'}
                  </span>
                </div>
              </div>

              {selectedEdge.isExpired && (
                <div className="rounded-lg border border-[#E8BF73]/50 bg-[#182326] p-3 text-xs text-[#E8BF73] flex items-start gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>
                    Grant expired ({formatDateOnly(selectedEdge.expiresAt)}) yet remains active in directory state.
                  </span>
                </div>
              )}

              <div className="space-y-2 pt-2 border-t border-[#293638]">
                <button
                  type="button"
                  onClick={() => toggleMitigatedEdge(selectedEdge.id)}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] transition-colors"
                >
                  <ShieldOff className="w-3.5 h-3.5" />
                  {mitigatedEdgeIds.includes(selectedEdge.id)
                    ? 'Restore Edge in Simulation'
                    : 'Simulate Edge Removal'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const edge = selectedEdge;
                    void createRemediationDraft({
                      title: `Mitigate ${edge.source} → ${edge.target} (${edge.type})`,
                      findingId: `thread-map-${edge.id}`,
                      targetEdgeId: edge.id,
                      proposedAction: 'remove_edge',
                      proposedPermission: edge.permissionScope,
                      businessJustification: `Counterfactual mitigation drafted from Thread Map edge ${edge.id} (${edge.type}, ${edge.sourceSystem}).`,
                    }).then((res) => {
                      if (res.ok) navigate('remediation');
                    });
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#86C7CF]/70"
                >
                  <Wrench className="w-3.5 h-3.5 text-[#86C7CF]" />
                  Draft Remediation from Edge
                </button>
              </div>
            </>
          ) : selectedNode && selectedNodeRisk ? (
            <>
              <div className="space-y-1.5 border-b border-[#293638] pb-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-mono uppercase tracking-wider text-[#86C7CF]">
                    {selectedNode.kind} · {selectedNode.category}
                  </span>
                  <SeverityLabel severity={selectedNodeRisk.severity} />
                </div>
                <h3 className="text-base font-display font-semibold text-[#E9E7DF]">
                  {selectedNode.displayName}
                </h3>
                <div className="text-xs font-mono text-[#A3B1AC]">
                  {selectedNode.id} · {selectedNode.provider}
                </div>
              </div>

              <div className="space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-[#A3B1AC]">Owner</span>
                  <span className="text-[#E9E7DF]">
                    {selectedNode.owner ?? 'Unassigned (Orphaned)'}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A3B1AC]">Environment / State</span>
                  <span className="font-mono text-[#E9E7DF]">
                    {selectedNode.environment} · {selectedNode.accountState}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-[#A3B1AC]">Node Risk Score</span>
                  <span className="font-mono text-[#E99A65] font-semibold">
                    {selectedNodeRisk.totalScore} / 100
                  </span>
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[#E9E7DF]">
                  Observed Permissions
                </div>
                <div className="font-mono text-[11px] text-[#A3B1AC] bg-[#0B1012] border border-[#293638] rounded p-2.5 space-y-1">
                  {selectedNode.permissions.map((p) => (
                    <div key={p}>· {p}</div>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <div className="text-xs font-medium text-[#E9E7DF]">
                  Risk Drivers
                </div>
                <ul className="space-y-1 text-xs text-[#A3B1AC]">
                  {selectedNodeRisk.explanations.map((ex, i) => (
                    <li key={i}>· {ex}</li>
                  ))}
                </ul>
              </div>

              <div className="space-y-2 pt-2 border-t border-[#293638]">
                {selectedNode.kind === 'identity' && (
                  <button
                    type="button"
                    onClick={() =>
                      navigate('counterfactual', { focusNodeId: selectedNode.id })
                    }
                    className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] transition-colors"
                  >
                    <GitBranch className="w-3.5 h-3.5" />
                    Simulate Compromise Blast Radius
                  </button>
                )}
                <button
                  type="button"
                  onClick={() =>
                    openAnalystWithPrompt(
                      `Analyze attack paths and blast radius involving ${selectedNode.displayName} (${selectedNode.id}).`,
                      selectedNode.id,
                    )
                  }
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#86C7CF]/60"
                >
                  <Sparkles className="w-3.5 h-3.5 text-[#86C7CF]" />
                  Ask AI Analyst About Node
                </button>
              </div>
            </>
          ) : (
            <div className="text-xs text-[#A3B1AC] space-y-3 py-6">
              <div className="text-sm font-display font-semibold text-[#E9E7DF]">
                Click any node or edge to inspect
              </div>
              <p className="leading-relaxed">
                Select an identity, AI agent, MCP bridge, or directional edge on the canvas to
                inspect trust provenance, evidence IDs, and counterfactual mitigations.
              </p>
              <button
                type="button"
                onClick={() => setSelectedNodeId('nexus-reporting-agent')}
                className="px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#86C7CF] hover:border-[#86C7CF]/60"
              >
                Inspect Nexus Reporting Agent
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
