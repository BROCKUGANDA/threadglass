import {
  AttackPath,
  ExposureFinding,
  GraphEdge,
  GraphNode,
  RiskFactorBreakdown,
  Severity,
} from './types';
import {
  detectCircularDelegations,
  findBoundedPaths,
  selectPreferredBreakEdge,
} from './graph';
import { sanitizeUntrustedMetadata } from './security';

const RISK_WEIGHTS = {
  privilegeSeverity: 0.209,
  resourceSensitivity: 0.228,
  hopScore: 0.133,
  identityTrustLevel: 0.114,
  exposureConditions: 0.114,
  evidenceFreshness: 0.05,
  ownershipQuality: 0.076,
  controlStrength: 0.076,
} as const;

function weightedRiskScore(factors: Omit<RiskFactorBreakdown, 'totalScore' | 'severity' | 'explanations'>): number {
  const weighted =
    factors.privilegeSeverity * RISK_WEIGHTS.privilegeSeverity +
    factors.resourceSensitivity * RISK_WEIGHTS.resourceSensitivity +
    factors.hopScore * RISK_WEIGHTS.hopScore +
    factors.identityTrustLevel * RISK_WEIGHTS.identityTrustLevel +
    Math.min(100, factors.exposureConditions) * RISK_WEIGHTS.exposureConditions +
    factors.evidenceFreshness * RISK_WEIGHTS.evidenceFreshness +
    factors.ownershipQuality * RISK_WEIGHTS.ownershipQuality +
    factors.controlStrength * RISK_WEIGHTS.controlStrength;
  return Math.round(Math.min(100, Math.max(5, weighted)));
}

const SENSITIVITY_SCORES: Record<string, number> = {
  critical: 98,
  high: 78,
  moderate: 48,
  internal: 22,
};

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
  const resourceSensitivity =
    SENSITIVITY_SCORES[target?.sensitivity ?? 'moderate'] ?? 50;
  if (target?.sensitivity === 'critical') {
    explanations.push(`Target resource "${sanitizeUntrustedMetadata(target.displayName, 160)}" is classified as critical sensitivity.`);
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
  const controlStrength = es.some((e) => (e.permissionScope ?? '').includes('*')) ? 90 : 52;
  if (es.some((e) => (e.permissionScope ?? '').includes('*'))) {
    explanations.push('Wildcard or broad permission scope detected on delegated edge.');
  }

  // All 8 factors participate in the weighted score via shared weights.
  // Evidence freshness (reliability of source observations) lowers the score
  // of inferred or unevidenced links instead of being display-only.
  const totalScore = weightedRiskScore({
    privilegeSeverity,
    resourceSensitivity,
    hopScore,
    identityTrustLevel,
    exposureConditions: Math.min(100, exposureConditions),
    evidenceFreshness,
    ownershipQuality,
    controlStrength,
  });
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
    node.privilegeLevel === 'admin'
      ? 92
      : node.privilegeLevel === 'elevated'
        ? 74
        : node.privilegeLevel === 'read_only'
          ? 25
          : 42;
  const resourceSensitivity =
    node.kind === 'resource'
      ? SENSITIVITY_SCORES[node.sensitivity ?? 'internal'] ?? 40
      : node.category === 'privileged'
        ? 62
        : 40;
  const ownershipQuality = node.kind === 'identity' && !node.owner ? 88 : 25;
  const isStale = node.accountState === 'stale' || node.accountState === 'orphaned';
  const staleRisk = isStale ? 85 : 30;
  const hasExpired = connected.some((e) => e.isExpired);
  const AI_SURFACE = new Set(['ai_agent', 'agent_sub', 'mcp_server']);
  const identityTrustLevel =
    node.category === 'external'
      ? 90
      : AI_SURFACE.has(node.category)
        ? 80
        : node.category === 'privileged'
          ? 72
          : ['api_token', 'oauth_app', 'service', 'workload'].includes(node.category)
            ? 68
            : 50;
  const exposureConditions = hasExpired ? 95 : isStale ? 75 : 30;
  const allConfirmed =
    connected.length > 0 &&
    connected.every((e) => e.confidence === 'confirmed' && Boolean(e.evidenceId));
  const evidenceFreshness = connected.length === 0 ? 70 : allConfirmed ? 90 : 60;
  const hasWildcard = connected.some((e) => (e.permissionScope ?? '').includes('*'));
  const hasBroadWrite = connected.some(
    (e) =>
      e.type === 'ADMINISTERS' ||
      e.type === 'WRITES' ||
      e.type === 'ASSUMES_ROLE' ||
      e.type === 'DELEGATES_TO',
  );
  const controlStrength = hasWildcard
    ? 90
    : hasBroadWrite
      ? 70
      : connected.some((e) => e.type === 'READS' || e.type === 'CONNECTS_TO')
        ? 50
        : 40;

  const explanations: string[] = [];
  if (node.kind === 'identity' && !node.owner) {
    explanations.push('Unowned non-human or orphaned identity without accountable steward.');
  }
  if (node.accountState === 'stale') {
    explanations.push('No observed authentication activity within 90-day hygiene window.');
  }
  if (node.accountState === 'orphaned') {
    explanations.push('Orphaned identity no longer tied to an active owner or HR record.');
  }
  if (hasExpired) {
    explanations.push('Connected to an expired credential or OAuth grant still active.');
  }
  if (hasWildcard) {
    explanations.push('Connected to a wildcard-scoped permission grant.');
  }
  if (node.riskIndicators.length > 0) {
    explanations.push(...node.riskIndicators);
  }
  if (explanations.length === 0) {
    explanations.push('Standard baseline posture derived from observed permissions.');
  }

  const totalScore = weightedRiskScore({
    privilegeSeverity,
    resourceSensitivity,
    hopScore: 100,
    identityTrustLevel,
    exposureConditions,
    evidenceFreshness,
    ownershipQuality,
    controlStrength,
  });

  return {
    privilegeSeverity,
    resourceSensitivity,
    hopScore: 100,
    identityTrustLevel,
    exposureConditions,
    evidenceFreshness,
    ownershipQuality,
    controlStrength,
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
  // Every identity category can be an initial compromise entry point; include
  // service accounts, workloads, tokens, OAuth apps, and MCP servers instead
  // of only humans/external/ai_agent.
  const entryIdentities = nodeList.filter((n) => n.kind === 'identity');
  const AI_SURFACE = new Set(['ai_agent', 'agent_sub', 'mcp_server']);
  const NON_HUMAN_SURFACE = new Set([
    'ai_agent',
    'agent_sub',
    'mcp_server',
    'service',
    'workload',
    'oauth_app',
    'api_token',
  ]);

  // 1. Flagship and general indirect paths to critical resources
  for (const identity of entryIdentities) {
    for (const resource of criticalResources) {
      const { paths, truncated } = findBoundedPaths(identity.id, resource.id, nodeList, activeEdges, {
        maxHops: 6,
        maxPaths: 3,
      });
      const matchingPaths = paths.filter((p) => p.hops >= 1);
      if (truncated && matchingPaths.length === 0) {
        // Truncation hid every path: report the gap honestly instead of
        // silently dropping the finding for this pair.
        findings.push({
          id: `finding-${identity.id}-to-${resource.id}-truncated`,
          title: `Indirect access to ${sanitizeUntrustedMetadata(resource.displayName, 120)} could not be fully explored (traversal truncated)`,
          category: 'indirect_access',
          severity: 'medium',
          risk: calculatePathRisk([], []),
          impactedIdentityIds: [identity.id],
          targetResourceId: resource.id,
          paths: [],
          owner: identity.owner ?? 'Unassigned (SecOps Triage)',
          status: 'open',
          verificationStatus: 'unverified',
          truncated: true,
          recommendedAction:
            'Graph exploration stopped early; re-run with a smaller graph or higher traversal budget before trusting reachability results.',
          recommendedEdgeId: '',
          evidenceIds: [],
        });
        continue;
      }
      if (matchingPaths.length > 0) {
        const primary = matchingPaths[0];
        if (primary.risk.totalScore < 60) continue;

        const isAgentChain = AI_SURFACE.has(identity.category);
        const isNonHuman = NON_HUMAN_SURFACE.has(identity.category);
        const hasExpired = primary.hasExpiredEdge;
        // Prefer breaking the intermediate transitive bridge (role assumption,
        // delegation, or connector) over the final write edge or legitimate
        // operational grants.
        const breakEdgeId = selectPreferredBreakEdge(primary.edgeIds, edgeList);

        findings.push({
          id: `finding-${identity.id}-to-${resource.id}`,
          title:
            primary.hops < 2
              ? `Direct Critical Access from ${sanitizeUntrustedMetadata(identity.displayName, 120)} to ${sanitizeUntrustedMetadata(resource.displayName, 120)}`
              : isAgentChain
                ? `Indirect AI Agent Delegation Reaches ${sanitizeUntrustedMetadata(resource.displayName, 120)}`
                : isNonHuman
                  ? `Indirect Non-Human Delegation from ${sanitizeUntrustedMetadata(identity.displayName, 120)} Reaches ${sanitizeUntrustedMetadata(resource.displayName, 120)}`
                  : `Indirect Multi-Hop Access from ${sanitizeUntrustedMetadata(identity.displayName, 120)} to ${sanitizeUntrustedMetadata(resource.displayName, 120)}`,
          category: hasExpired
            ? 'expired_active_grant'
            : isNonHuman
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
          paths: matchingPaths,
          owner: identity.owner ?? 'Unassigned (SecOps Triage)',
          status: 'open',
          verificationStatus: truncated ? 'unverified' : 'failing_invariant',
          truncated: truncated ? true : undefined,
          recommendedAction: `Revoke or scope-restrict transitive bridge edge (${breakEdgeId}) while preserving direct staging analytics access.`,
          recommendedEdgeId: breakEdgeId,
          evidenceIds: primary.evidenceIds,
        });
      }
    }
  }

  // 2. Circular delegation detection (report up to 5 distinct loops)
  const cycles = detectCircularDelegations(nodeList, activeEdges);
  cycles.slice(0, 5).forEach((cycle, cycleIndex) => {
    const firstNode = nodeList.find((n) => n.id === cycle[0]);
    const cycleNodes = cycle
      .map((id) => nodeList.find((n) => n.id === id))
      .filter((n): n is GraphNode => Boolean(n));
    const cycleEdges: GraphEdge[] = [];
    for (let i = 0; i < cycle.length - 1; i++) {
      const edge = activeEdges.find(
        (e) => e.source === cycle[i] && e.target === cycle[i + 1],
      );
      if (edge) cycleEdges.push(edge);
    }
    const baseRisk = calculatePathRisk(cycleNodes, cycleEdges);
    const cycleRisk = {
      ...baseRisk,
      explanations: [
        `Mutual delegation cycle: ${cycle.join(' -> ')}.`,
        'Circular trust makes privilege revocation non-deterministic without graph cycle breaking.',
        ...baseRisk.explanations,
      ],
    };
    findings.push({
      id:
        cycleIndex === 0
          ? `finding-circular-${cycle[0]}`
          : `finding-circular-${cycle[0]}-${cycleIndex}`,
      title: `Circular Role Delegation Loop Detected (${cycle.length - 1} Identities)`,
      category: 'circular_delegation',
      severity: cycleRisk.severity,
      risk: cycleRisk,
      impactedIdentityIds: cycle.slice(0, -1),
      targetResourceId: cycle[0],
      paths: [],
      owner: firstNode?.owner ?? 'Identity Platform Team',
      status: 'open',
      verificationStatus: 'unverified',
      recommendedAction: 'Break redundant back-edge delegation in role assumption graph.',
      recommendedEdgeId: selectPreferredBreakEdge(
        cycleEdges.map((e) => e.id),
        activeEdges,
      ),
      evidenceIds: cycleEdges
        .map((e) => e.evidenceId)
        .filter((id): id is string => Boolean(id)),
    });
  });

  // Deduplicate and sort highest risk first
  const unique = new Map<string, ExposureFinding>();
  for (const f of findings) {
    if (!unique.has(f.id)) unique.set(f.id, f);
  }
  return Array.from(unique.values()).sort(
    (a, b) => b.risk.totalScore - a.risk.totalScore,
  );
}
