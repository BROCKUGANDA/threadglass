import {
  AttackPath,
  ExposureFinding,
  GraphEdge,
  GraphNode,
  RiskFactorBreakdown,
  Severity,
} from './types';
import { detectCircularDelegations, findBoundedPaths } from './graph';

export function scoreToSeverity(score: number): Severity {
  if (score >= 82) return 'critical';
  if (score >= 65) return 'high';
  if (score >= 42) return 'medium';
  if (score >= 20) return 'low';
  return 'informational';
}

export function calculatePathRisk(
  pathNodes: GraphNode[],
  pathEdges: GraphEdge[],
): RiskFactorBreakdown {
  const ns = pathNodes ?? [];
  const es = pathEdges ?? [];
  const explanations: string[] = [];
  const target = ns[ns.length - 1];
  const source = ns[0];

  // 1. Privilege severity (0-100)
  const hasAdmin = es.some(
    (e) => e.type === 'ADMINISTERS' || e.type === 'WRITES' || e.type === 'ASSUMES_ROLE',
  );
  const privilegeSeverity = hasAdmin ? 92 : es.some((e) => e.type === 'DELEGATES_TO') ? 76 : 58;
  if (hasAdmin) {
    explanations.push('Chain includes high-privilege role assumption, write, or administrative edge.');
  }

  // 2. Resource sensitivity (0-100)
  const sensMap: Record<string, number> = {
    critical: 98,
    high: 78,
    moderate: 48,
    internal: 22,
  };
  const resourceSensitivity = sensMap[target?.sensitivity ?? 'moderate'] ?? 50;
  if (target?.sensitivity === 'critical') {
    explanations.push(`Target resource "${target.displayName}" is classified as critical sensitivity.`);
  }

  // 3. Hop score (shorter paths are easier to exploit)
  const hops = Math.max(1, es.length);
  const hopScore = Math.max(15, 100 - (hops - 1) * 14);
  explanations.push(`Path length is ${hops} hop${hops === 1 ? '' : 's'} (${hops <= 3 ? 'direct/short' : 'indirect multi-hop'} reachability).`);

  // 4. Identity trust level (non-human AI agents, external, unowned carry higher risk)
  const hasAgent = ns.some((n) => n.category === 'ai_agent' || n.category === 'mcp_server');
  const hasExternal = ns.some((n) => n.category === 'external');
  const identityTrustLevel = hasExternal ? 90 : hasAgent ? 80 : source?.privilegeLevel === 'admin' ? 85 : 55;
  if (hasAgent) {
    explanations.push('Traversal traverses autonomous AI agent or MCP tool identity boundary.');
  }

  // 5. Exposure conditions (expired grants active, cross-env)
  const hasExpired = es.some((e) => Boolean(e.isExpired));
  const crossEnv = new Set(es.map((e) => e.environment)).size > 1;
  const exposureConditions = (hasExpired ? 95 : 40) + (crossEnv ? 15 : 0);
  if (hasExpired) {
    explanations.push('Includes an expired grant that remains active in source directory state.');
  }
  if (crossEnv) {
    explanations.push('Crosses environment boundary toward production assets.');
  }

  // 6. Evidence freshness
  const allConfirmed = es.every((e) => e.confidence === 'confirmed' && Boolean(e.evidenceId));
  const evidenceFreshness = allConfirmed ? 90 : 60;

  // 7. Ownership quality
  const unownedCount = ns.filter((n) => n.kind === 'identity' && !n.owner).length;
  const ownershipQuality = unownedCount > 0 ? 88 : 30;
  if (unownedCount > 0) {
    explanations.push(`${unownedCount} identity node(s) along the chain have no assigned owner.`);
  }

  // 8. Control strength (inverted risk contribution: weak control = higher risk)
  const controlStrength = es.some((e) => e.permissionScope.includes('*')) ? 90 : 52;
  if (es.some((e) => e.permissionScope.includes('*'))) {
    explanations.push('Wildcard or broad permission scope detected on delegated edge.');
  }

  const weighted =
    privilegeSeverity * 0.22 +
    resourceSensitivity * 0.24 +
    hopScore * 0.14 +
    identityTrustLevel * 0.12 +
    Math.min(100, exposureConditions) * 0.12 +
    ownershipQuality * 0.08 +
    controlStrength * 0.08;

  const totalScore = Math.round(Math.min(100, Math.max(5, weighted)));
  const severity = scoreToSeverity(totalScore);

  return {
    privilegeSeverity,
    resourceSensitivity,
    hopScore,
    identityTrustLevel,
    exposureConditions: Math.min(100, exposureConditions),
    evidenceFreshness,
    ownershipQuality,
    controlStrength,
    totalScore,
    severity,
    explanations,
  };
}

export function calculateNodeRisk(
  node: GraphNode,
  edges: GraphEdge[],
): RiskFactorBreakdown {
  if (!node) {
    return {
      privilegeSeverity: 0,
      resourceSensitivity: 0,
      hopScore: 0,
      identityTrustLevel: 0,
      exposureConditions: 0,
      evidenceFreshness: 0,
      ownershipQuality: 0,
      controlStrength: 0,
      totalScore: 5,
      severity: 'informational',
      explanations: ['No node provided for risk calculation.'],
    };
  }
  const connected = (edges ?? []).filter((e) => e.source === node.id || e.target === node.id);
  const privilegeSeverity =
    node.privilegeLevel === 'admin' ? 92 : node.privilegeLevel === 'elevated' ? 74 : 42;
  const resourceSensitivity =
    node.sensitivity === 'critical' ? 96 : node.sensitivity === 'high' ? 76 : 40;
  const ownershipQuality = node.kind === 'identity' && !node.owner ? 88 : 25;
  const staleRisk = node.accountState === 'stale' || node.accountState === 'orphaned' ? 85 : 30;
  const hasExpired = connected.some((e) => e.isExpired);

  const explanations: string[] = [];
  if (node.kind === 'identity' && !node.owner) {
    explanations.push('Unowned non-human or orphaned identity without accountable steward.');
  }
  if (node.accountState === 'stale') {
    explanations.push('No observed authentication activity within 90-day hygiene window.');
  }
  if (hasExpired) {
    explanations.push('Connected to an expired credential or OAuth grant still active.');
  }
  if (node.riskIndicators.length > 0) {
    explanations.push(...node.riskIndicators);
  }
  if (explanations.length === 0) {
    explanations.push('Standard baseline posture derived from observed permissions.');
  }

  const totalScore = Math.round(
    Math.min(
      100,
      privilegeSeverity * 0.35 +
        resourceSensitivity * 0.25 +
        ownershipQuality * 0.2 +
        staleRisk * 0.2,
    ),
  );

  return {
    privilegeSeverity,
    resourceSensitivity,
    hopScore: 100,
    identityTrustLevel: node.category === 'ai_agent' ? 78 : 50,
    exposureConditions: hasExpired ? 90 : 35,
    evidenceFreshness: 90,
    ownershipQuality,
    controlStrength: 55,
    totalScore,
    severity: scoreToSeverity(totalScore),
    explanations,
  };
}

export function deriveFindingsFromGraph(
  nodes: GraphNode[],
  edges: GraphEdge[],
  mitigatedEdgeIds: string[] = [],
): ExposureFinding[] {
  const nodeList = nodes ?? [];
  const edgeList = edges ?? [];
  const mitigated = mitigatedEdgeIds ?? [];
  const activeEdges = edgeList.filter((e) => !mitigated.includes(e.id));
  const findings: ExposureFinding[] = [];
  const criticalResources = nodeList.filter(
    (n) => n.kind === 'resource' && (n.sensitivity === 'critical' || n.sensitivity === 'high'),
  );
  const entryIdentities = nodeList.filter(
    (n) =>
      n.kind === 'identity' &&
      (n.category === 'ai_agent' || n.category === 'external' || n.category === 'human'),
  );

  // 1. Flagship and general indirect paths to critical resources
  for (const identity of entryIdentities) {
    for (const resource of criticalResources) {
      const { paths } = findBoundedPaths(identity.id, resource.id, nodeList, activeEdges, {
        maxHops: 6,
        maxPaths: 3,
      });
      const indirectPaths = paths.filter((p) => p.hops >= 2);
      if (indirectPaths.length > 0) {
        const primary = indirectPaths[0];
        if (primary.risk.totalScore < 60) continue;

        const isAgentChain = identity.category === 'ai_agent';
        const hasExpired = primary.hasExpiredEdge;
        // Prefer breaking the non-direct privilege bridge edge (usually edge index 1 or 2)
        const breakEdgeId =
          primary.edgeIds.length >= 3
            ? primary.edgeIds[2]
            : primary.edgeIds[primary.edgeIds.length - 1];

        findings.push({
          id: `finding-${identity.id}-to-${resource.id}`,
          title: isAgentChain
            ? `Indirect AI Agent Delegation Reaches ${resource.displayName}`
            : `Indirect Multi-Hop Access from ${identity.displayName} to ${resource.displayName}`,
          category: hasExpired
            ? 'expired_active_grant'
            : isAgentChain
              ? 'excessive_agent_delegation'
              : identity.category === 'external'
                ? 'external_trust'
                : 'indirect_access',
          severity: primary.risk.severity,
          risk: primary.risk,
          impactedIdentityIds: primary.nodeIds.filter((id) =>
            nodeList.some((n) => n.id === id && n.kind === 'identity'),
          ),
          targetResourceId: resource.id,
          paths: indirectPaths,
          owner: identity.owner ?? 'Unassigned (SecOps Triage)',
          status: 'open',
          verificationStatus: 'failing_invariant',
          recommendedAction: `Revoke or scope-restrict transitive bridge edge (${breakEdgeId}) while preserving direct staging analytics access.`,
          recommendedEdgeId: breakEdgeId,
          evidenceIds: primary.evidenceIds,
        });
      }
    }
  }

  // 2. Circular delegation detection
  const cycles = detectCircularDelegations(nodeList, activeEdges);
  if (cycles.length > 0) {
    const cycle = cycles[0];
    const firstNode = nodeList.find((n) => n.id === cycle[0]);
    const cycleEdge = activeEdges.find(
      (e) => e.source === cycle[cycle.length - 2] && e.target === cycle[0],
    );
    findings.push({
      id: `finding-circular-${cycle[0]}`,
      title: `Circular Role Delegation Loop Detected (${cycle.length - 1} Identities)`,
      category: 'circular_delegation',
      severity: 'high',
      risk: {
        privilegeSeverity: 75,
        resourceSensitivity: 70,
        hopScore: 80,
        identityTrustLevel: 72,
        exposureConditions: 85,
        evidenceFreshness: 88,
        ownershipQuality: firstNode?.owner ? 40 : 85,
        controlStrength: 75,
        totalScore: 74,
        severity: 'high',
        explanations: [
          `Mutual delegation cycle: ${cycle.join(' -> ')}.`,
          'Circular trust makes privilege revocation non-deterministic without graph cycle breaking.',
        ],
      },
      impactedIdentityIds: cycle.slice(0, -1),
      targetResourceId: cycle[0],
      paths: [],
      owner: firstNode?.owner ?? 'Identity Platform Team',
      status: 'open',
      verificationStatus: 'unverified',
      recommendedAction: 'Break redundant back-edge delegation in role assumption graph.',
      recommendedEdgeId: cycleEdge?.id ?? '',
      evidenceIds: cycleEdge?.evidenceId ? [cycleEdge.evidenceId] : [],
    });
  }

  // Deduplicate and sort highest risk first
  const unique = new Map<string, ExposureFinding>();
  for (const f of findings) {
    if (!unique.has(f.id)) unique.set(f.id, f);
  }
  return Array.from(unique.values()).sort(
    (a, b) => b.risk.totalScore - a.risk.totalScore,
  );
}
