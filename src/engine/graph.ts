import {
  AttackPath,
  ConfidenceLevel,
  Environment,
  GraphEdge,
  GraphNode,
} from './types';
import { calculatePathRisk } from './risk';

export interface TraversalOptions {
  maxHops?: number;
  environment?: Environment | 'all';
  includeIndirect?: boolean;
  mitigatedEdgeIds?: string[];
  injectedEdges?: GraphEdge[];
  maxPaths?: number;
  maxVisitedSteps?: number;
}

export interface BlastRadiusResult {
  startNodeId: string;
  reachableIdentityIds: string[];
  reachableResourceIds: string[];
  criticalResourceIds: string[];
  paths: AttackPath[];
  hopLayers: Array<{
    hop: number;
    nodeIds: string[];
    edgeIds: string[];
  }>;
  truncated: boolean;
}

export function applyCounterfactualOverlay(
  baseEdges: GraphEdge[],
  mitigatedEdgeIds: string[] = [],
  injectedEdges: GraphEdge[] = [],
): GraphEdge[] {
  const base = baseEdges ?? [];
  const mitigatedSet = new Set(mitigatedEdgeIds ?? []);
  const filtered = base.filter((edge) => !mitigatedSet.has(edge.id));
  if ((injectedEdges ?? []).length === 0) return filtered;
  return [
    ...filtered,
    ...(injectedEdges ?? []).map((edge) => ({
      ...edge,
      confidence: 'simulated' as ConfidenceLevel,
    })),
  ];
}

export function buildAdjacency(
  edges: GraphEdge[],
  environment: Environment | 'all' = 'all',
  includeIndirect = true,
): Map<string, GraphEdge[]> {
  const adj = new Map<string, GraphEdge[]>();
  for (const edge of edges) {
    if (!includeIndirect && !edge.isDirect) continue;
    // Filter strictly when an environment constraint is specified: only edges that
    // belong to the requested environment participate in traversal.
    if (environment !== 'all' && edge.environment !== environment) continue;
    const list = adj.get(edge.source) ?? [];
    list.push(edge);
    adj.set(edge.source, list);
  }
  return adj;
}

export function findBoundedPaths(
  sourceId: string,
  targetId: string,
  nodes: GraphNode[],
  edges: GraphEdge[],
  options: TraversalOptions = {},
): { paths: AttackPath[]; truncated: boolean } {
  if (options == null) options = {};
  const maxHops = Math.min(Math.max(Math.floor(Number(options.maxHops ?? 8)) || 8, 1), 12);
  const requestedMaxPaths = Math.floor(Number(options.maxPaths ?? 25));
  const maxPaths = Math.min(
    Math.max(Number.isFinite(requestedMaxPaths) ? requestedMaxPaths : 25, 1),
    1000,
  );
  const requestedMaxSteps = Math.floor(Number(options.maxVisitedSteps ?? 4000));
  const maxVisitedSteps = Math.min(
    Math.max(Number.isFinite(requestedMaxSteps) ? requestedMaxSteps : 4000, 1),
    50000,
  );
  // Gather a wider candidate pool so truncation still returns the highest-risk
  // paths rather than whichever paths DFS happened to find first.
  const collectLimit = Math.min(1000, Math.max(maxPaths, maxPaths * 4));
  const environment = options.environment ?? 'all';
  const includeIndirect = options.includeIndirect ?? true;

  const nodeMap = new Map((nodes ?? []).map((n) => [n.id, n]));
  if (!nodeMap.has(sourceId) || !nodeMap.has(targetId)) {
    return { paths: [], truncated: false };
  }

  const effectiveEdges = applyCounterfactualOverlay(
    edges ?? [],
    options.mitigatedEdgeIds,
    options.injectedEdges,
  );
  const adj = buildAdjacency(effectiveEdges, environment, includeIndirect);

  const results: AttackPath[] = [];
  const seenSignatures = new Set<string>();
  let steps = 0;
  let truncated = false;

  const currentNodes: string[] = [sourceId];
  const currentEdges: GraphEdge[] = [];
  const onPath = new Set<string>([sourceId]);

  function dfs(nodeId: string, depth: number) {
    if (results.length >= collectLimit || steps >= maxVisitedSteps) {
      truncated = true;
      return;
    }
    if (depth >= maxHops) return;

    const outgoing = adj.get(nodeId) ?? [];
    for (const edge of outgoing) {
      steps += 1;
      if (steps > maxVisitedSteps) {
        truncated = true;
        return;
      }
      // Edges referencing nodes outside the snapshot cannot be traversed.
      if (!nodeMap.has(edge.target)) continue;

      const closesAtTarget = edge.target === targetId;
      // Cycle detection: a back edge is only permitted when it closes a path on
      // the target itself (source === target self-reachability); otherwise skip.
      if (!closesAtTarget && onPath.has(edge.target)) continue;

      currentNodes.push(edge.target);
      currentEdges.push(edge);
      if (edge.target !== sourceId) onPath.add(edge.target);

      if (edge.target === targetId) {
        const signature = `${currentNodes.join('>')}::${currentEdges.map((e) => e.id).join(',')}`;
        if (!seenSignatures.has(signature)) {
          seenSignatures.add(signature);
          const pathNodes: GraphNode[] = [];
          {
            const seenIds = new Set<string>();
            for (const id of currentNodes) {
              const n = nodeMap.get(id);
              if (!n || seenIds.has(n.id)) continue;
              seenIds.add(n.id);
              pathNodes.push(n);
            }
          }
          const risk = calculatePathRisk(pathNodes, [...currentEdges]);
          const hasExpiredEdge = currentEdges.some((e) => Boolean(e.isExpired));
          const hasUnownedNode = pathNodes.some((n) => !n.owner);
          const confidence: ConfidenceLevel = currentEdges.some((e) => e.confidence === 'simulated')
            ? 'simulated'
            : currentEdges.some((e) => e.confidence === 'inferred')
              ? 'inferred'
              : 'confirmed';

          results.push({
            id: `path-${sourceId}-${targetId}-${results.length + 1}`,
            sourceId,
            targetId,
            nodeIds: [...currentNodes],
            edgeIds: currentEdges.map((e) => e.id),
            hops: currentEdges.length,
            risk,
            confidence,
            hasExpiredEdge,
            hasUnownedNode,
            evidenceIds: currentEdges
              .map((e) => e.evidenceId)
              .filter((id): id is string => Boolean(id)),
          });
        }
      } else {
        dfs(edge.target, depth + 1);
      }

      if (edge.target !== sourceId) onPath.delete(edge.target);
      currentEdges.pop();
      currentNodes.pop();
    }
  }

  dfs(sourceId, 0);

  results.sort((a, b) => b.risk.totalScore - a.risk.totalScore || a.hops - b.hops);
  if (results.length > maxPaths) {
    results.length = maxPaths;
    truncated = true;
  }
  return { paths: results, truncated };
}

export function computeBlastRadius(
  startNodeId: string,
  nodes: GraphNode[],
  edges: GraphEdge[],
  options: TraversalOptions = {},
): BlastRadiusResult {
  if (options == null) options = {};
  const maxHops = Math.min(Math.max(Math.floor(Number(options.maxHops ?? 6)) || 6, 1), 10);
  const environment = options.environment ?? 'all';
  const includeIndirect = options.includeIndirect ?? true;
  const nodeMap = new Map((nodes ?? []).map((n) => [n.id, n]));
  const effectiveEdges = applyCounterfactualOverlay(
    edges ?? [],
    options.mitigatedEdgeIds,
    options.injectedEdges,
  );
  const adj = buildAdjacency(effectiveEdges, environment, includeIndirect);

  if (!nodeMap.has(startNodeId)) {
    return {
      startNodeId,
      reachableIdentityIds: [],
      reachableResourceIds: [],
      criticalResourceIds: [],
      paths: [],
      hopLayers: [],
      truncated: false,
    };
  }

  // BFS to build shortest hop layers and discover all reachable nodes cleanly
  const visitedDepth = new Map<string, number>([[startNodeId, 0]]);
  const queue: Array<{ id: string; hop: number }> = [{ id: startNodeId, hop: 0 }];
  const hopMap = new Map<number, { nodeIds: Set<string>; edgeIds: Set<string> }>();

  while (queue.length > 0) {
    const current = queue.shift()!;
    // Skip stale queue entries superseded by a shorter discovery path.
    if (visitedDepth.get(current.id) !== current.hop) continue;
    if (current.hop >= maxHops) continue;

    const outgoing = adj.get(current.id) ?? [];
    for (const edge of outgoing) {
      if (!nodeMap.has(edge.target) || edge.target === current.id) continue;
      const nextHop = current.hop + 1;
      const prevDepth = visitedDepth.get(edge.target);
      if (prevDepth === undefined || nextHop < prevDepth) {
        visitedDepth.set(edge.target, nextHop);
        const layer = hopMap.get(nextHop) ?? {
          nodeIds: new Set<string>(),
          edgeIds: new Set<string>(),
        };
        layer.nodeIds.add(edge.target);
        layer.edgeIds.add(edge.id);
        hopMap.set(nextHop, layer);
        queue.push({ id: edge.target, hop: nextHop });
      }
    }
  }

  const reachableIdentityIds: string[] = [];
  const reachableResourceIds: string[] = [];
  const criticalResourceIds: string[] = [];

  for (const [id, hop] of visitedDepth.entries()) {
    if (hop === 0) continue;
    const node = nodeMap.get(id);
    if (!node) continue;
    if (node.kind === 'identity') {
      reachableIdentityIds.push(id);
    } else {
      reachableResourceIds.push(id);
      if (node.sensitivity === 'critical' || node.sensitivity === 'high') {
        criticalResourceIds.push(id);
      }
    }
  }

  const allPaths: AttackPath[] = [];
  let truncated = false;
  for (const resourceId of reachableResourceIds) {
    const { paths, truncated: wasTruncated } = findBoundedPaths(
      startNodeId,
      resourceId,
      nodes,
      effectiveEdges,
      {
        ...options,
        maxHops,
        maxPaths: 5,
        includeIndirect,
        mitigatedEdgeIds: [],
        injectedEdges: [],
      },
    );
    if (wasTruncated) truncated = true;
    allPaths.push(...paths);
  }

  allPaths.sort((a, b) => b.risk.totalScore - a.risk.totalScore || a.hops - b.hops);

  const hopLayers = Array.from(hopMap.entries())
    .sort((a, b) => a[0] - b[0])
    .map(([hop, data]) => ({
      hop,
      nodeIds: Array.from(data.nodeIds),
      edgeIds: Array.from(data.edgeIds),
    }));

  return {
    startNodeId,
    reachableIdentityIds,
    reachableResourceIds,
    criticalResourceIds,
    paths: allPaths,
    hopLayers,
    truncated,
  };
}

/**
 * Chooses the safest single edge to break on a path: prefers intermediate
 * delegation / role-assumption / connector bridges over the entry edge and
 * the final write edge, and never recommends a legitimate required grant
 * when alternatives exist.
 */
export function selectPreferredBreakEdge(
  pathEdgeIds: string[],
  edges: GraphEdge[],
): string {
  const edgeList = edges ?? [];
  const orderedEdges = (pathEdgeIds ?? [])
    .map((id) => edgeList.find((e) => e.id === id))
    .filter((e): e is GraphEdge => Boolean(e));
  if (orderedEdges.length === 0) return '';
  const nonLegitimate = orderedEdges.filter((e) => !e.isLegitimateRequired);
  const intermediate = nonLegitimate.filter((e) => {
    const idx = orderedEdges.indexOf(e);
    return idx > 0 && idx < orderedEdges.length - 1;
  });
  const bridgeTypes = new Set(['ASSUMES_ROLE', 'DELEGATES_TO', 'CONNECTS_TO', 'TRUSTS']);
  const pool = intermediate.length > 0 ? intermediate : nonLegitimate;
  const preferred = pool.find((e) => bridgeTypes.has(e.type));
  const chosen =
    preferred ??
    intermediate[0] ??
    nonLegitimate.find((e) => orderedEdges.indexOf(e) > 0) ??
    nonLegitimate[0] ??
    orderedEdges[orderedEdges.length - 1];
  return chosen?.id ?? pathEdgeIds[pathEdgeIds.length - 1] ?? '';
}

export function detectCircularDelegations(
  nodes: GraphNode[],
  edges: GraphEdge[],
): string[][] {
  const adj = buildAdjacency(edges ?? [], 'all', true);
  const nodeMap = new Map((nodes ?? []).map((n) => [n.id, n]));
  const cycles: string[][] = [];
  const seenCycleKeys = new Set<string>();
  // Fan-out guard: identity->identity DFS resets its on-stack set on backtrack,
  // so a high out-degree bundle explodes before the depth/cycle caps return.
  // Budgeting edge examinations bounds every start node's traversal up front.
  const maxStepsPerStart = 1024;
  const maxStepsTotal = 16384;
  let totalSteps = 0;

  const canonicalCycleKey = (seq: string[]): string => {
    // Rotation-invariant key: same loop reported from any entry node dedupes,
    // distinct loops over the same node set keep separate identities.
    let best: string[] | null = null;
    for (let i = 0; i < seq.length; i++) {
      const rot = [...seq.slice(i), ...seq.slice(0, i)];
      if (best === null || rot.join('>') < best.join('>')) best = rot;
    }
    return best!.join('>');
  };

  for (const startNode of nodes ?? []) {
    if (!startNode || startNode.kind !== 'identity') continue;
    const stack: string[] = [startNode.id];
    const visitedOnStack = new Set<string>([startNode.id]);
    let stepsThisStart = 0;

    const walk = (curr: string, depth: number) => {
      if (depth > 5 || cycles.length >= 10) return;
      if (stepsThisStart >= maxStepsPerStart || totalSteps >= maxStepsTotal) return;
      for (const edge of adj.get(curr) ?? []) {
        stepsThisStart += 1;
        totalSteps += 1;
        if (stepsThisStart >= maxStepsPerStart || totalSteps >= maxStepsTotal) return;
        const targetNode = nodeMap.get(edge.target);
        if (!targetNode || targetNode.kind !== 'identity') continue;
        if (edge.target === startNode.id) {
          const key = canonicalCycleKey(stack);
          if (!seenCycleKeys.has(key)) {
            seenCycleKeys.add(key);
            cycles.push([...stack, startNode.id]);
          }
          continue;
        }
        if (!visitedOnStack.has(edge.target)) {
          visitedOnStack.add(edge.target);
          stack.push(edge.target);
          walk(edge.target, depth + 1);
          stack.pop();
          visitedOnStack.delete(edge.target);
        }
      }
    };

    walk(startNode.id, 0);
  }

  return cycles;
}
