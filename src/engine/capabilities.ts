import { detectCircularDelegations, applyCounterfactualOverlay } from './graph';
import { calculateNodeRisk } from './risk';
import { hmacSha256Hex, timingSafeEqualHex } from './crypto';
import {
  EvidenceRecord,
  ExposureFinding,
  GraphEdge,
  GraphNode,
  IntegrationConnector,
  PathSpecExecutionResult,
  PathSpecRule,
  RemediationPlan,
  Severity,
  TenantWorkspace,
} from './types';

export interface HygieneScannerFinding {
  id: string;
  title: string;
  pillar:
    | 'Identity Hygiene'
    | 'AI & MCP Governance'
    | 'Path & Graph Analytics'
    | 'Zero-Trust Controls'
    | 'Automation & SOAR'
    | 'Audit & Forensics';
  severity: Severity;
  count: number;
  affectedIds: string[];
  summary: string;
  recommendation: string;
}

export function runHygieneScannerSuite(params: {
  nodes: GraphNode[];
  edges: GraphEdge[];
  findings: ExposureFinding[];
  integrations: IntegrationConnector[];
  mitigatedEdgeIds: string[];
}): HygieneScannerFinding[] {
  const p = params ?? {};
  const { nodes, edges, findings, integrations, mitigatedEdgeIds } = p;
  const nodeList = (nodes ?? []).filter(Boolean);
  const edgeList = (edges ?? []).filter(Boolean);
  const findingList = (findings ?? []).filter(Boolean);
  const integrationList = (integrations ?? []).filter(Boolean);
  const mitigatedList = mitigatedEdgeIds ?? [];
  const activeEdges = applyCounterfactualOverlay(edgeList, mitigatedList);
  const identities = nodeList.filter((n) => n.kind === 'identity');
  const resources = nodeList.filter((n) => n.kind === 'resource');

  // 1. Shadow Admins (non-human or non-privileged category carrying admin privilegeLevel)
  const shadowAdmins = identities.filter(
    (n) =>
      n.privilegeLevel === 'admin' &&
      n.category !== 'privileged' &&
      n.category !== 'human',
  );

  // 2. Orphaned AI Agents & Sub-Agents
  const unownedAgents = identities.filter(
    (n) =>
      (n.category === 'ai_agent' ||
        n.category === 'agent_sub' ||
        n.category === 'mcp_server') &&
      !n.owner,
  );

  // 3. Stale / Departed Credential Drift
  const staleCreds = identities.filter(
    (n) => n.accountState === 'stale' || n.accountState === 'orphaned',
  );

  // 4. Cross-Environment Privilege Bleed (dev/staging node connecting directly to prod node)
  const nodeMap = new Map(nodeList.map((n) => [n.id, n]));
  const crossEnvEdges = activeEdges.filter((e) => {
    const src = nodeMap.get(e.source);
    const dst = nodeMap.get(e.target);
    return (
      src &&
      dst &&
      src.environment !== 'production' &&
      dst.environment === 'production'
    );
  });

  // 5. Unowned Elevated Identities
  const unownedElevated = identities.filter(
    (n) => !n.owner && (n.privilegeLevel === 'admin' || n.privilegeLevel === 'elevated'),
  );

  // 6. Circular Trust Loops
  const loops = detectCircularDelegations(nodeList, activeEdges);

  // 7. Expired Grants Still Active in Edge Layer
  const expiredActive = activeEdges.filter((e) => e.isExpired);

  // 8. Over-Scoped External Vendors
  const externalIdentities = identities.filter((n) => n.category === 'external');

  // 9. High Fan-Out MCP Bridges (>= 2 outbound edges)
  const mcpHighFanout = identities.filter(
    (n) =>
      n.category === 'mcp_server' &&
      activeEdges.filter((e) => e.source === n.id).length >= 2,
  );

  // 10. OAuth Apps with write/admin permissions
  const riskyOauth = identities.filter(
    (n) =>
      n.category === 'oauth_app' &&
      n.permissions.some((p) => /write|admin|export|all/i.test(p)),
  );

  // 11. Degraded Telemetry Blindspots
  const degradedConnectors = integrationList.filter((c) => c.status !== 'connected');

  // 12. High-Chokepoint Bridges appearing in multiple open exposure paths
  const edgePathHits = new Map<string, number>();
  for (const f of findingList) {
    for (const p of f.paths) {
      for (const eid of p.edgeIds) {
        edgePathHits.set(eid, (edgePathHits.get(eid) ?? 0) + 1);
      }
    }
  }
  const chokepointEdges = Array.from(edgePathHits.entries())
    .filter(([, cnt]) => cnt >= 2)
    .map(([eid]) => eid);

  const criticalResCount = resources.filter((r) => r.sensitivity === 'critical').length;

  return [
    {
      id: 'scan-shadow-admins',
      title: 'Non-Human Shadow Admin Identities',
      pillar: 'Identity Hygiene',
      severity: shadowAdmins.length > 0 ? 'high' : 'low',
      count: shadowAdmins.length,
      affectedIds: shadowAdmins.map((n) => n.id),
      summary: `${shadowAdmins.length} non-human workload/service/token nodes hold full admin rights.`,
      recommendation: 'Downgrade admin wildcards to time-bounded scoped IAM roles.',
    },
    {
      id: 'scan-unowned-agents',
      title: 'Unowned AI Agents & MCP Bridges',
      pillar: 'AI & MCP Governance',
      severity: unownedAgents.length > 0 ? 'critical' : 'low',
      count: unownedAgents.length,
      affectedIds: unownedAgents.map((n) => n.id),
      summary: `${unownedAgents.length} autonomous agents or MCP servers lack a registered human owner.`,
      recommendation: 'Assign engineering owner metadata and bind least-privilege allowlists.',
    },
    {
      id: 'scan-stale-drift',
      title: 'Departed / Stale Account Credential Drift',
      pillar: 'Identity Hygiene',
      severity: staleCreds.length > 0 ? 'critical' : 'low',
      count: staleCreds.length,
      affectedIds: staleCreds.map((n) => n.id),
      summary: `${staleCreds.length} stale or orphaned identities still carry active edges.`,
      recommendation: 'Revoke legacy PATs, Terraform tokens, and orphaned OAuth grants.',
    },
    {
      id: 'scan-cross-env',
      title: 'Cross-Environment Privilege Bleed (Non-Prod -> Prod)',
      pillar: 'Zero-Trust Controls',
      severity: crossEnvEdges.length > 0 ? 'high' : 'low',
      count: crossEnvEdges.length,
      affectedIds: crossEnvEdges.map((e) => e.id),
      summary: `${crossEnvEdges.length} active trust edges cross from staging/dev directly into production across ${criticalResCount} crown assets.`,
      recommendation: 'Enforce strict environment boundary PathSpec rules.',
    },
    {
      id: 'scan-unowned-elevated',
      title: 'Unowned Elevated Accounts',
      pillar: 'Identity Hygiene',
      severity: unownedElevated.length > 0 ? 'high' : 'low',
      count: unownedElevated.length,
      affectedIds: unownedElevated.map((n) => n.id),
      summary: `${unownedElevated.length} elevated/admin principals have no accountable steward.`,
      recommendation: 'Assign owners via Bulk Owner Assignment before next quarterly review.',
    },
    {
      id: 'scan-circular-loops',
      title: 'Circular Role & Delegation Loops',
      pillar: 'Path & Graph Analytics',
      severity: loops.length > 0 ? 'medium' : 'low',
      count: loops.length,
      affectedIds: loops.flat(),
      summary: `${loops.length} mutually trusting delegation cycle(s) detected in active graph.`,
      recommendation: 'Break bidirectional AssumeRole cycles into strict directed DAG hops.',
    },
    {
      id: 'scan-expired-grants',
      title: 'Expired Permissions Still Traversable',
      pillar: 'Zero-Trust Controls',
      severity: expiredActive.length > 0 ? 'high' : 'low',
      count: expiredActive.length,
      affectedIds: expiredActive.map((e) => e.id),
      summary: `${expiredActive.length} permission grant(s) passed expiration timestamps yet remain active.`,
      recommendation: 'Execute automated expiry cleanup in Remediation Studio.',
    },
    {
      id: 'scan-external-vendors',
      title: 'External Vendor Access Footprint',
      pillar: 'Zero-Trust Controls',
      severity: externalIdentities.length > 2 ? 'medium' : 'low',
      count: externalIdentities.length,
      affectedIds: externalIdentities.map((n) => n.id),
      summary: `${externalIdentities.length} third-party vendor/contractor identities mapped in graph.`,
      recommendation: 'Verify PathSpec unreachability toward Vault & Ledger crown jewels.',
    },
    {
      id: 'scan-mcp-fanout',
      title: 'High Fan-Out MCP Protocol Servers',
      pillar: 'AI & MCP Governance',
      severity: mcpHighFanout.length > 0 ? 'high' : 'low',
      count: mcpHighFanout.length,
      affectedIds: mcpHighFanout.map((n) => n.id),
      summary: `${mcpHighFanout.length} MCP servers fan out to >= 2 downstream roles or data stores.`,
      recommendation: 'Export scoped MCP tool allowlist JSON to restrict tool invocation targets.',
    },
    {
      id: 'scan-oauth-write',
      title: 'Write-Capable OAuth Applications',
      pillar: 'AI & MCP Governance',
      severity: riskyOauth.length > 0 ? 'medium' : 'low',
      count: riskyOauth.length,
      affectedIds: riskyOauth.map((n) => n.id),
      summary: `${riskyOauth.length} connected OAuth apps hold write/admin/export scopes.`,
      recommendation: 'Review OAuth token scopes against read-only reporting requirements.',
    },
    {
      id: 'scan-telemetry-blindspots',
      title: 'Degraded Connector Telemetry Coverage',
      pillar: 'Automation & SOAR',
      severity: degradedConnectors.length > 0 ? 'medium' : 'low',
      count: degradedConnectors.length,
      affectedIds: degradedConnectors.map((c) => c.id),
      summary:
        degradedConnectors.length > 0
          ? `${degradedConnectors.length} connector(s) report degraded/incomplete auth coverage.`
          : 'All configured telemetry adapters report healthy coverage.',
      recommendation: 'Rotate OAuth refresh credentials in Integrations or 3D Telemetry Hub.',
    },
    {
      id: 'scan-chokepoints',
      title: 'Multi-Finding Chokepoint Bridges',
      pillar: 'Path & Graph Analytics',
      severity: chokepointEdges.length > 0 ? 'critical' : 'low',
      count: chokepointEdges.length,
      affectedIds: chokepointEdges,
      summary: `${chokepointEdges.length} bridge edges appear in 2+ separate critical exposure findings.`,
      recommendation: 'Prioritize cutting high-betweenness chokepoints in Counterfactual Lab.',
    },
  ];
}

export interface ThreatHuntFilter {
  kind: 'all' | 'identity' | 'resource';
  category: string;
  environment: 'all' | 'production' | 'staging' | 'development';
  minRisk: number;
  unownedOnly: boolean;
  staleOnly: boolean;
  searchText: string;
  /** Optional explicit node allowlist used when pivoting from a hygiene scanner. */
  nodeIds?: string[];
}

export interface SavedThreatHunt {
  id: string;
  name: string;
  description: string;
  filter: ThreatHuntFilter;
}

export const PRESET_THREAT_HUNTS: SavedThreatHunt[] = [
  {
    id: 'hunt-unowned-ai',
    name: 'Unowned AI Agents & MCP Bridges',
    description: 'Finds autonomous agents, sub-agents, or MCP connectors operating without an assigned human steward.',
    filter: {
      kind: 'identity',
      category: 'ai_surface',
      environment: 'all',
      minRisk: 40,
      unownedOnly: true,
      staleOnly: false,
      searchText: '',
    },
  },
  {
    id: 'hunt-stale-tokens',
    name: 'Stale & Departed Identities',
    description: 'Detects departed personnel, stale credentials, and orphaned accounts still active in topology.',
    filter: {
      kind: 'identity',
      category: 'all',
      environment: 'all',
      minRisk: 20,
      unownedOnly: false,
      staleOnly: true,
      searchText: '',
    },
  },
  {
    id: 'hunt-prod-high-risk',
    name: 'Production High-Risk Identities (>=70)',
    description: 'Surfaces production identities carrying excessive composite risk scores.',
    filter: {
      kind: 'identity',
      category: 'all',
      environment: 'production',
      minRisk: 70,
      unownedOnly: false,
      staleOnly: false,
      searchText: '',
    },
  },
  {
    id: 'hunt-mcp-servers',
    name: 'All MCP Protocol Servers',
    description: 'Lists every Model Context Protocol bridge bridging agents to enterprise systems.',
    filter: {
      kind: 'identity',
      category: 'mcp_server',
      environment: 'all',
      minRisk: 0,
      unownedOnly: false,
      staleOnly: false,
      searchText: '',
    },
  },
  {
    id: 'hunt-unowned-all',
    name: 'All Unowned Identities',
    description: 'Every service, token, OAuth app, or workload lacking ownership governance.',
    filter: {
      kind: 'identity',
      category: 'all',
      environment: 'all',
      minRisk: 0,
      unownedOnly: true,
      staleOnly: false,
      searchText: '',
    },
  },
  {
    id: 'hunt-external-trust',
    name: 'External Vendors & Contractors',
    description: 'Audits outside partners, vendor identities, and federated external guests.',
    filter: {
      kind: 'identity',
      category: 'external',
      environment: 'all',
      minRisk: 0,
      unownedOnly: false,
      staleOnly: false,
      searchText: '',
    },
  },
  {
    id: 'hunt-crown-resources',
    name: 'Production Crown Resources',
    description: 'Inspects high-sensitivity production databases, vaults, and control planes.',
    filter: {
      kind: 'resource',
      category: 'all',
      environment: 'production',
      minRisk: 0,
      unownedOnly: false,
      staleOnly: false,
      searchText: '',
    },
  },
  {
    id: 'hunt-oauth-apps',
    name: 'Connected OAuth Applications',
    description: 'Reviews SaaS OAuth integrations holding bearer or workspace scopes.',
    filter: {
      kind: 'identity',
      category: 'oauth_app',
      environment: 'all',
      minRisk: 0,
      unownedOnly: false,
      staleOnly: false,
      searchText: '',
    },
  },
];

export interface ThreatHuntMatch {
  node: GraphNode;
  riskScore: number;
  severity: Severity;
  inboundEdges: number;
  outboundEdges: number;
}

export function executeThreatHuntQuery(
  nodes: GraphNode[],
  edges: GraphEdge[],
  filter: ThreatHuntFilter,
): ThreatHuntMatch[] {
  // Normalize into locals so caller filter objects are never mutated.
  const raw = filter ?? ({} as Partial<ThreatHuntFilter>);
  const kind = raw.kind ?? 'all';
  const category = raw.category ?? 'all';
  const environment = raw.environment ?? 'all';
  const minRisk = typeof raw.minRisk === 'number' && Number.isFinite(raw.minRisk) ? raw.minRisk : 0;
  const unownedOnly = raw.unownedOnly === true;
  const staleOnly = raw.staleOnly === true;
  const q = (raw.searchText ?? '').trim().toLowerCase();
  const allowedNodeIds =
    Array.isArray(raw.nodeIds) && raw.nodeIds.length > 0
      ? new Set(raw.nodeIds.filter((id): id is string => typeof id === 'string'))
      : null;
  const nodeList = (nodes ?? []).filter(Boolean);
  const edgeList = (edges ?? []).filter(Boolean);
  const AI_SURFACE = new Set(['ai_agent', 'agent_sub', 'mcp_server']);
  const matches: ThreatHuntMatch[] = [];

  for (const node of nodeList) {
    if (!node) continue;
    if (allowedNodeIds && !allowedNodeIds.has(node.id)) continue;
    if (kind !== 'all' && node.kind !== kind) continue;
    if (category === 'ai_surface') {
      if (!AI_SURFACE.has(node.category)) continue;
    } else if (category !== 'all' && node.category !== category) {
      continue;
    }
    if (environment !== 'all' && node.environment !== environment) continue;
    if (unownedOnly && node.owner && node.owner.trim() !== '') continue;
    if (staleOnly && node.accountState !== 'stale' && node.accountState !== 'orphaned') {
      continue;
    }
    if (
      q &&
      !node.displayName.toLowerCase().includes(q) &&
      !node.id.toLowerCase().includes(q) &&
      !node.provider.toLowerCase().includes(q) &&
      !(node.owner ?? '').toLowerCase().includes(q)
    ) {
      continue;
    }

    const r = calculateNodeRisk(node, edgeList);
    if (r.totalScore < minRisk) continue;

    const inboundEdges = edgeList.filter((e) => e.target === node.id).length;
    const outboundEdges = edgeList.filter((e) => e.source === node.id).length;
    matches.push({
      node,
      riskScore: r.totalScore,
      severity: r.severity,
      inboundEdges,
      outboundEdges,
    });
  }

  return matches.sort((a, b) => b.riskScore - a.riskScore);
}

export type ComplianceFrameworkId = 'soc2' | 'iso27001' | 'nist_ai' | 'eu_ai_act';

export interface ComplianceControlResult {
  controlId: string;
  title: string;
  status: 'PASS' | 'FAIL' | 'PARTIAL';
  evidenceSummary: string;
  remediationHint: string;
}

export interface ComplianceFrameworkAssessment {
  id: ComplianceFrameworkId;
  name: string;
  subtitle: string;
  readinessPct: number;
  passingCount: number;
  totalCount: number;
  controls: ComplianceControlResult[];
}

export function evaluateComplianceFrameworks(params: {
  nodes: GraphNode[];
  findings: ExposureFinding[];
  rules: PathSpecRule[];
  latestResults: Record<string, PathSpecExecutionResult>;
  integrations: IntegrationConnector[];
  remediations: RemediationPlan[];
  evidence: EvidenceRecord[];
  mitigatedEdgeIds: string[];
}): ComplianceFrameworkAssessment[] {
  const {
    nodes,
    findings,
    rules,
    latestResults,
    integrations,
    remediations,
    evidence,
    mitigatedEdgeIds,
  } = params ?? {};

  const ruleList = (rules ?? []).filter(Boolean);
  const resultMap = latestResults ?? {};
  const integrationList = (integrations ?? []).filter(Boolean);
  const remediationList = (remediations ?? []).filter(Boolean);
  const evidenceList = (evidence ?? []).filter(Boolean);
  const mitigatedList = mitigatedEdgeIds ?? [];
  const nodeList = (nodes ?? []).filter(Boolean);
  const findingList = (findings ?? []).filter(Boolean);

  const passingRules = ruleList.filter((r) => resultMap[r.id]?.outcome === 'PASS').length;
  const totalRules = Math.max(1, ruleList.length);
  const allConnectorsHealthy =
    integrationList.length > 0 && integrationList.every((c) => c.status === 'connected');
  const staleCount = nodeList.filter(
    (n) => n.accountState === 'stale' || n.accountState === 'orphaned',
  ).length;
  const unownedAiCount = nodeList.filter(
    (n) =>
      (n.category === 'ai_agent' || n.category === 'agent_sub' || n.category === 'mcp_server') &&
      !n.owner,
  ).length;
  const hasVerifiedRemediation = remediationList.some(
    (r) => r.status === 'verified' || r.status === 'applied_sim',
  );
  const criticalFindingsCount = findingList.filter((f) => f.severity === 'critical').length;
  const aiNodes = nodeList.filter(
    (n) =>
      n.category === 'ai_agent' || n.category === 'agent_sub' || n.category === 'mcp_server',
  );
  const unownedAiNodeCount = aiNodes.filter((n) => !n.owner).length;
  const aiLedgerRule =
    ruleList.find((r) => r.id === 'deny-reporting-agent-prod-ledger') ??
    ruleList.find(
      (r) =>
        r.subject?.identity === 'nexus-reporting-agent' &&
        r.target?.resource === 'prod-customer-ledger',
    );
  const aiLedgerOutcome = aiLedgerRule ? resultMap[aiLedgerRule.id]?.outcome ?? 'PENDING' : 'MISSING';

  const buildFramework = (
    id: ComplianceFrameworkId,
    name: string,
    subtitle: string,
    controls: ComplianceControlResult[],
  ): ComplianceFrameworkAssessment => {
    const scoreSum = controls.reduce(
      (acc, c) => acc + (c.status === 'PASS' ? 1 : c.status === 'PARTIAL' ? 0.5 : 0),
      0,
    );
    const passingCount = controls.filter((c) => c.status === 'PASS').length;
    return {
      id,
      name,
      subtitle,
      readinessPct: Math.round((scoreSum / Math.max(1, controls.length)) * 100),
      passingCount,
      totalCount: controls.length,
      controls,
    };
  };

  return [
    buildFramework('soc2', 'SOC 2 Type II', 'Trust Services Criteria · Security & Access', [
      {
        controlId: 'CC6.1',
        title: 'Logical Access Controls & Crown-Asset Isolation',
        status: criticalFindingsCount === 0 ? 'PASS' : 'FAIL',
        evidenceSummary:
          criticalFindingsCount === 0
            ? 'Zero unmitigated critical multi-hop paths reach crown assets.'
            : `${criticalFindingsCount} critical transitive path(s) currently reach crown resources.`,
        remediationHint: 'Break critical MCP/service bridges in Counterfactual Lab.',
      },
      {
        controlId: 'CC6.2',
        title: 'Deprovisioning of Terminated / Stale Credentials',
        status: staleCount === 0 ? 'PASS' : 'FAIL',
        evidenceSummary: `${staleCount} stale or orphaned credential identity(s) detected.`,
        remediationHint: 'Revoke expired PATs and departed contractor/SRE bindings.',
      },
      {
        controlId: 'CC6.6',
        title: 'Automated Access Boundary Invariant Verification',
        status:
          passingRules === totalRules ? 'PASS' : passingRules > 0 ? 'PARTIAL' : 'FAIL',
        evidenceSummary: `${passingRules}/${ruleList.length} PathSpec invariants passing.`,
        remediationHint: 'Resolve failing PathSpec reachability assertions.',
      },
      {
        controlId: 'CC7.2',
        title: 'Continuous Telemetry & Tamper-Evident Audit Logging',
        status: allConnectorsHealthy && evidenceList.length > 0 ? 'PASS' : 'PARTIAL',
        evidenceSummary: `${evidenceList.length} hash-chained evidence records; ${integrationList.filter((c) => c.status === 'connected').length}/${integrationList.length} feeds healthy.`,
        remediationHint: 'Repair degraded connector OAuth scope to restore 100% coverage.',
      },
    ]),
    buildFramework(
      'iso27001',
      'ISO/IEC 27001:2022',
      'Annex A Identity, Change Control & Cryptography',
      [
        {
          controlId: 'A.5.15',
          title: 'Multi-Hop Access Policy & Privilege Boundaries',
          status:
            criticalFindingsCount === 0
              ? 'PASS'
              : mitigatedList.length > 0 && criticalFindingsCount <= 1
                ? 'PARTIAL'
                : 'FAIL',
          evidenceSummary: `${mitigatedList.length} mitigation edge(s) active; ${findingList.length} open findings, ${criticalFindingsCount} critical.`,
          remediationHint: 'Apply counterfactual cuts across all critical bridge edges.',
        },
        {
          controlId: 'A.5.18',
          title: 'Ownership Assignment for Non-Human Accounts',
          status:
            nodeList.filter((n) => n.kind === 'identity' && !n.owner).length === 0
              ? 'PASS'
              : 'PARTIAL',
          evidenceSummary: `${nodeList.filter((n) => n.kind === 'identity' && !n.owner).length} unowned identity accounts remaining.`,
          remediationHint: 'Use Bulk Owner Assignment in Capabilities Suite.',
        },
        {
          controlId: 'A.8.32',
          title: 'Separation of Duties Change Approval Workflow',
          status: hasVerifiedRemediation ? 'PASS' : 'PARTIAL',
          evidenceSummary: `${remediationList.length} tracked change plans with peer CISO/Owner gate.`,
          remediationHint: 'Simulate and verify at least one remediation plan.',
        },
        {
          controlId: 'A.8.15',
          title: 'Cryptographic Event Chaining & Log Integrity',
          status: evidenceList.length >= 4 ? 'PASS' : 'PARTIAL',
          evidenceSummary: `${evidenceList.length} SHA-256 chained evidence artifacts sealed.`,
          remediationHint: 'Verify hash integrity inside Evidence Vault.',
        },
      ],
    ),
    buildFramework(
      'nist_ai',
      'NIST AI RMF 1.0',
      'GOVERN, MAP & MANAGE Controls for Autonomous Agents',
      [
        {
          controlId: 'GOVERN-1.4',
          title: 'Accountable Human Stewardship for AI Agents',
          status: unownedAiCount === 0 ? 'PASS' : 'FAIL',
          evidenceSummary: `${unownedAiCount} unowned AI agent / MCP server nodes.`,
          remediationHint: 'Assign human owners to all autonomous agents & sub-agents.',
        },
        {
          controlId: 'MAP-2.3',
          title: 'MCP Tool & Sub-Agent Delegation Mapping',
          status: aiNodes.length === 0 ? 'FAIL' : unownedAiNodeCount === 0 ? 'PASS' : 'PARTIAL',
          evidenceSummary: `${aiNodes.length} AI/MCP/sub-agent node(s) mapped in graph; ${unownedAiNodeCount} unowned.`,
          remediationHint: 'Assign accountable owners and keep MCP ecosystems connector synchronized.',
        },
        {
          controlId: 'MANAGE-2.2',
          title: 'Prevention of Transitive AI Writes to Crown Data',
          status:
            aiLedgerOutcome === 'PASS'
              ? 'PASS'
              : aiLedgerOutcome === 'INCONCLUSIVE'
                ? 'PARTIAL'
                : 'FAIL',
          evidenceSummary: aiLedgerRule
            ? `Rule "${aiLedgerRule.id}": ${aiLedgerOutcome}.`
            : 'No AI → crown-data PathSpec invariant is authored (FAIL).',
          remediationHint: 'Author and pass a deny PathSpec rule for nexus-reporting-agent → prod-customer-ledger.',
        },
      ],
    ),
    buildFramework('eu_ai_act', 'EU AI Act', 'Article 9 & 15 Robustness & Governance', [
      {
        controlId: 'ART-9',
        title: 'Pre-Deployment Blast-Radius Risk Simulation',
        status: mitigatedList.length > 0 ? 'PASS' : 'PARTIAL',
        evidenceSummary: `${mitigatedList.length} counterfactual containment cut(s) tested.`,
        remediationHint: 'Run a counterfactual cut simulation before deployment.',
      },
      {
        controlId: 'ART-12',
        title: 'Automatic Traceability & Immutable Decision Logs',
        status: evidenceList.length > 0 ? 'PASS' : 'FAIL',
        evidenceSummary: `${evidenceList.length} immutable audit & evidence entries logged.`,
        remediationHint: 'Maintain continuous PathSpec execution logs.',
      },
      {
        controlId: 'ART-15',
        title: 'Least-Privilege Resilience Against Prompt/Tool Hijack',
        status: criticalFindingsCount === 0 ? 'PASS' : 'FAIL',
        evidenceSummary: `${criticalFindingsCount} high-blast-radius AI/MCP paths remain open.`,
        remediationHint: 'Enforce unreachable PathSpec rules on all AI assistants.',
      },
    ]),
  ];
}

export type PolicyArtifactFormat =
  | 'terraform_iam'
  | 'opa_rego'
  | 'k8s_rbac'
  | 'mcp_allowlist'
  | 'github_actions'
  | 'markdown_brief';

export function generatePolicyArtifact(params: {
  format: PolicyArtifactFormat;
  tenant: TenantWorkspace;
  findings: ExposureFinding[];
  rules: PathSpecRule[];
  mitigatedEdgeIds: string[];
}): { filename: string; language: string; content: string } {
  const p = params ?? {};
  const { format, tenant, findings, rules, mitigatedEdgeIds } = p;
  const findingList = (findings ?? []).filter(Boolean);
  const ruleList = (rules ?? []).filter(Boolean);
  const mitigatedList = (mitigatedEdgeIds ?? []).filter((id): id is string => typeof id === 'string');
  const safeSlug =
    String(tenant?.slug ?? 'tenant')
      .toLowerCase()
      .replace(/[^a-z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 60) || 'tenant';
  const safeName =
    String(tenant?.name ?? 'Tenant')
      .replace(/[\u0000-\u001F\u007F]/g, ' ')
      .trim()
      .slice(0, 120) || 'Tenant';
  const sanitizeToken = (value: unknown, fallback: string): string => {
    const clean = String(value ?? '')
      .replace(/[^a-zA-Z0-9_.:-]+/g, '_')
      .slice(0, 128);
    return clean || fallback;
  };
  const tenantInfo = { slug: safeSlug, name: safeName };
  const topFinding = findingList[0];
  const breakEdge = sanitizeToken(
    mitigatedList[0] ?? topFinding?.recommendedEdgeId,
    'edge-flagship-3-bridge',
  );
  const safeEdgeList = (mitigatedList.length > 0 ? mitigatedList : [breakEdge])
    .map((id) => sanitizeToken(id, 'edge'))
    .slice(0, 50);
  const escapeComment = (value: string): string =>
    value.replace(/[\r\n]+/g, ' ').slice(0, 200);
  const escapeQuoted = (value: string): string =>
    escapeComment(value).replace(/\\/g, '\\\\').replace(/"/g, '\\"');
  const escapeMarkdown = (value: string): string =>
    escapeComment(value).replace(/`/g, "'");

  const validFormats: PolicyArtifactFormat[] = [
    'terraform_iam',
    'opa_rego',
    'k8s_rbac',
    'mcp_allowlist',
    'github_actions',
    'markdown_brief',
  ];
  const effectiveFormat: PolicyArtifactFormat = validFormats.includes(format)
    ? format
    : 'markdown_brief';

  if (effectiveFormat === 'terraform_iam') {
    return {
      filename: `${tenantInfo.slug}-least-privilege.tf`,
      language: 'hcl',
      content: `# Generated by THREADGLASS Policy Synthesizer for ${escapeComment(tenantInfo.name)}
# Targets highest-priority bridge: ${breakEdge}

resource "aws_iam_policy" "threadglass_guard_boundary" {
  name        = "${escapeQuoted(tenantInfo.slug)}-ai-mcp-boundary"
  description = "Blocks transitive AI/MCP escalation to crown data assets"

  policy = jsonencode({
    Version = "2012-10-17"
    Statement = [
      {
        Sid    = "DenyIndirectCrownAssetMutation"
        Effect = "Deny"
        Action = [
          "rds-db:connect",
          "kms:Decrypt",
          "s3:PutObject",
          "secretsmanager:GetSecretValue"
        ]
        Resource = [
          "arn:aws:rds:*:*:db:prod-customer-ledger",
          "arn:aws:kms:*:*:key/prod-treasury-vault"
        ]
        Condition = {
          StringEqualsIfExists = {
            "aws:PrincipalTag/identity_category" = ["ai_agent", "mcp_server", "agent_sub"]
          }
        }
      }
    ]
  })
}`,
    };
  }

  if (effectiveFormat === 'opa_rego') {
    return {
      filename: `${tenantInfo.slug}-pathspec-guard.rego`,
      language: 'rego',
      content: `package threadglass.guardrails

# Synthesized for ${escapeComment(tenantInfo.name)} (${ruleList.length} active PathSpec rules)
default allow_delegation = false

deny[msg] {
  input.edge.id == "${escapeQuoted(breakEdge)}"
  msg := sprintf("Blocked prohibited bridge edge %s under PathSpec zero-trust guardrail", [input.edge.id])
}

deny[msg] {
  input.subject.category == "ai_agent"
  input.target.sensitivity == "critical"
  not input.edge.isLegitimateRequired
  msg := sprintf("AI agent %s cannot traverse to critical resource %s", [input.subject.id, input.target.id])
}`,
    };
  }

  if (effectiveFormat === 'k8s_rbac') {
    return {
      filename: `${tenantInfo.slug}-mcp-isolation-rbac.yaml`,
      language: 'yaml',
      content: `apiVersion: networking.k8s.io/v1
kind: NetworkPolicy
metadata:
  name: threadglass-isolate-mcp-bridge
  namespace: ${escapeQuoted(tenantInfo.slug)}-ai-runtime
spec:
  podSelector:
    matchLabels:
      app: mcp-warehouse-bridge
  policyTypes:
    - Egress
  egress:
    - to:
        - namespaceSelector:
            matchLabels:
              environment: staging
      ports:
        - protocol: TCP
          port: 5432`,
    };
  }

  if (effectiveFormat === 'mcp_allowlist') {
    return {
      filename: `${tenantInfo.slug}-mcp-allowlist.json`,
      language: 'json',
      content: JSON.stringify(
        {
          schema: 'threadglass.mcp.allowlist/v1',
          tenant: tenantInfo.slug,
          generatedAt: new Date().toISOString(),
          blockedBridgeEdges: safeEdgeList,
          servers: [
            {
              id: 'mcp-warehouse-bridge',
              mode: 'strict_allowlist',
              allowedResources: ['staging-analytics-mart'],
              deniedResources: ['prod-customer-ledger', 'prod-treasury-vault'],
              requireHumanSteward: true,
            },
          ],
        },
        null,
        2,
      ),
    };
  }

  if (effectiveFormat === 'github_actions') {
    return {
      filename: 'threadglass-pathspec-ci.yml',
      language: 'yaml',
      content: `name: THREADGLASS PathSpec CI Gate
on: [pull_request, push]

jobs:
  verify-pathspec-invariants:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
      - name: Run Deterministic PathSpec Reachability Suite
        run: npx tsx src/cli/threadglass.ts test
        env:
          THREADGLASS_TENANT: ${escapeQuoted(tenantInfo.slug)}
          THREADGLASS_FAIL_ON_CRITICAL: "true"`,
    };
  }

  return {
    filename: `${tenantInfo.slug}-security-brief.md`,
    language: 'markdown',
    content: `# ${escapeMarkdown(tenantInfo.name)} — Security Architecture & Remediation Brief

- **Open Multi-Hop Findings:** ${findingList.length}
- **Active PathSpec Invariants:** ${ruleList.length}
- **Simulated Bridge Mitigations:** ${mitigatedList.length}

## Priority Remediation Action
1. Isolate bridge edge \`${safeEdgeList[0]}\` (${escapeMarkdown(topFinding?.title ?? 'AI Agent -> Crown Asset chain')}).
2. Enforce Separation of Duties approval workflow before deploying Terraform IAM boundaries.
3. Keep PathSpec CI checks enabled on every infrastructure PR.`,
  };
}

export type AlertRuleMetric =
  | 'critical_findings'
  | 'failing_pathspecs'
  | 'unowned_identities'
  | 'degraded_connectors'
  | 'expired_grants'
  | 'mean_risk_score';

export interface AlertRule {
  id: string;
  name: string;
  metric: AlertRuleMetric;
  threshold: number;
  severity: Severity;
  channel: 'slack' | 'pagerduty' | 'webhook';
  enabled: boolean;
}

export interface AlertNotification {
  id: string;
  ruleId: string;
  title: string;
  message: string;
  severity: Severity;
  channel: AlertRule['channel'];
  triggeredAt: string;
  status: 'open' | 'acknowledged' | 'resolved';
  targetPage: 'findings' | 'pathspec' | 'integrations' | 'capabilities';
}

export const DEFAULT_ALERT_RULES: AlertRule[] = [
  {
    id: 'alrt-critical-paths',
    name: 'Critical Multi-Hop Exposures Active',
    metric: 'critical_findings',
    threshold: 1,
    severity: 'critical',
    channel: 'pagerduty',
    enabled: true,
  },
  {
    id: 'alrt-pathspec-fail',
    name: 'PathSpec Invariant CI Regression',
    metric: 'failing_pathspecs',
    threshold: 1,
    severity: 'high',
    channel: 'slack',
    enabled: true,
  },
  {
    id: 'alrt-degraded-conn',
    name: 'Telemetry Connector Auth Degradation',
    metric: 'degraded_connectors',
    threshold: 1,
    severity: 'medium',
    channel: 'webhook',
    enabled: true,
  },
];

export function evaluateAlertRules(params: {
  rules: AlertRule[];
  findings: ExposureFinding[];
  pathspecRules: PathSpecRule[];
  latestResults: Record<string, PathSpecExecutionResult>;
  nodes: GraphNode[];
  integrations: IntegrationConnector[];
}): AlertNotification[] {
  const p = params ?? {};
  const { rules, findings, pathspecRules, latestResults, nodes, integrations } = p;
  const ruleList = (rules ?? []).filter(Boolean);
  const findingList = (findings ?? []).filter(Boolean);
  const pathspecList = (pathspecRules ?? []).filter(Boolean);
  const resultMap = latestResults ?? {};
  const nodeList = (nodes ?? []).filter(Boolean);
  const integrationList = (integrations ?? []).filter(Boolean);
  const now = new Date().toISOString();

  const criticalCount = findingList.filter((f) => f.severity === 'critical').length;
  const failingPathSpecs = pathspecList.filter(
    (r) => resultMap[r.id]?.outcome === 'FAIL',
  ).length;
  const unownedCount = nodeList.filter((n) => n.kind === 'identity' && !n.owner).length;
  const degradedCount = integrationList.filter((c) => c.status !== 'connected').length;
  const expiredGrantCount = findingList.filter((f) => f.category === 'expired_active_grant').length;
  const meanRiskScore =
    findingList.length > 0
      ? Math.round(
          findingList.reduce((acc, f) => acc + (f.risk?.totalScore ?? 0), 0) / findingList.length,
        )
      : 0;

  const triggered: AlertNotification[] = [];

  for (const r of ruleList) {
    if (!r?.enabled) continue;
    let currentValue = 0;
    let targetPage: AlertNotification['targetPage'] = 'findings';
    if (r.metric === 'critical_findings') {
      currentValue = criticalCount;
      targetPage = 'findings';
    } else if (r.metric === 'failing_pathspecs') {
      currentValue = failingPathSpecs;
      targetPage = 'pathspec';
    } else if (r.metric === 'unowned_identities') {
      currentValue = unownedCount;
      targetPage = 'capabilities';
    } else if (r.metric === 'degraded_connectors') {
      currentValue = degradedCount;
      targetPage = 'integrations';
    } else if (r.metric === 'expired_grants') {
      currentValue = expiredGrantCount;
      targetPage = 'findings';
    } else if (r.metric === 'mean_risk_score') {
      currentValue = meanRiskScore;
      targetPage = 'findings';
    }

    const threshold = typeof r.threshold === 'number' && r.threshold >= 0 ? r.threshold : 0;
    if (currentValue >= threshold && currentValue > 0) {
      triggered.push({
        id: `notif-${r.id}-${triggered.length + 1}`,
        ruleId: r.id,
        title: r.name,
        message: `Observed ${currentValue} (threshold >= ${threshold}) routed via ${(r.channel ?? 'unknown').toUpperCase()}.`,
        severity: r.severity,
        channel: r.channel,
        triggeredAt: now,
        status: 'open',
        targetPage,
      });
    }
  }

  return triggered;
}

const WEBHOOK_PRIVATE_IPV4 =
  /^(?:0\.|10\.|127\.|169\.254\.|192\.168\.|100\.(?:6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.|172\.(?:1[6-9]|2\d|3[01])\.)/;

/**
 * Validates that a webhook endpoint is a public HTTPS URL without embedded
 * credentials, private/loopback hosts, or non-routable IP literals.
 */
export function isSafeWebhookEndpoint(rawUrl: string): boolean {
  const candidate = (rawUrl ?? '').trim();
  if (candidate.length < 12 || candidate.length > 2048) return false;
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    return false;
  }
  if (url.protocol !== 'https:') return false;
  if (url.username || url.password) return false;
  if (url.port && url.port !== '443') return false;
  const host = url.hostname.toLowerCase().replace(/\.$/, '');
  if (!host) return false;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.home.arpa')
  ) {
    return false;
  }
  if (host.startsWith('[') || host.includes(':')) {
    // Reject IPv6 loopback, link-local, and unique-local literals.
    const bare = host.replace(/^\[|\]$/g, '');
    if (bare === '::1' || bare === '::' || /^f[cd]/i.test(bare) || /^fe[89ab]/i.test(bare)) {
      return false;
    }
    return true;
  }
  if (/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)) {
    return !WEBHOOK_PRIVATE_IPV4.test(host);
  }
  // Public DNS name must contain at least one dot and a valid TLD-like label.
  return /^(?=.{4,253}$)(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(host);
}

export function buildSignedWebhookPayload(params: {
  tenantSlug: string;
  endpointUrl: string;
  eventType: string;
  findingsCount: number;
  failingPathSpecs: number;
  /** Shared signing secret. When omitted an empty key is used for demo payloads only. */
  secret?: string;
}): {
  signatureHeader: string;
  payloadJson: string;
  validUrl: boolean;
  timestamp: number;
  signatureAlgorithm: 'hmac-sha256';
} {
  const p = params ?? {};
  const validUrl = isSafeWebhookEndpoint(p.endpointUrl ?? '');
  const timestamp = Math.floor(Date.now() / 1000);
  const body = {
    schema: 'threadglass.webhook.v1',
    event: p.eventType ?? 'unknown',
    tenant: p.tenantSlug ?? 'unknown',
    sentAt: new Date(timestamp * 1000).toISOString(),
    timestamp,
    metrics: {
      openFindings: p.findingsCount ?? 0,
      failingPathSpecs: p.failingPathSpecs ?? 0,
    },
  };
  const payloadJson = JSON.stringify(body, null, 2);
  const secret = typeof p.secret === 'string' ? p.secret : '';
  const signature = hmacSha256Hex(secret, `${timestamp}.${payloadJson}`);
  return {
    signatureHeader: `t=${timestamp},v1=tg_hmac_${signature}`,
    payloadJson,
    validUrl,
    timestamp,
    signatureAlgorithm: 'hmac-sha256',
  };
}

/**
 * Verifies a THREADGLASS webhook signature header (`t=...,v1=tg_hmac_...`)
 * against the raw payload JSON and shared secret, enforcing replay tolerance.
 */
export function verifySignedWebhookPayload(params: {
  secret: string;
  payloadJson: string;
  signatureHeader: string;
  toleranceSeconds?: number;
  nowSeconds?: number;
}): { valid: boolean; reason?: string } {
  const header = typeof params?.signatureHeader === 'string' ? params.signatureHeader : '';
  const parts = new Map(
    header
      .split(',')
      .map((chunk) => chunk.trim().split('='))
      .filter((pair) => pair.length === 2)
      .map(([k, v]) => [k.trim(), v.trim()] as const),
  );
  const t = Number(parts.get('t'));
  const provided = parts.get('v1') ?? '';
  if (!Number.isFinite(t) || t <= 0) return { valid: false, reason: 'Missing or invalid timestamp.' };
  if (!provided.startsWith('tg_hmac_')) return { valid: false, reason: 'Missing v1 signature.' };
  const tolerance = params.toleranceSeconds ?? 300;
  const now = params.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (Math.abs(now - t) > tolerance) return { valid: false, reason: 'Signature timestamp outside replay tolerance.' };
  const expected = `tg_hmac_${hmacSha256Hex(params.secret ?? '', `${t}.${params.payloadJson ?? ''}`)}`;
  if (!timingSafeEqualHex(provided, expected)) return { valid: false, reason: 'Signature mismatch.' };
  return { valid: true };
}

let snapSerial = 0;

export interface WorkspaceSnapshotRecord {
  id: string;
  label: string;
  capturedAt: string;
  nodeCount: number;
  edgeCount: number;
  openFindingsCount: number;
  meanRiskScore: number;
  passingPathSpecs: number;
  totalPathSpecs: number;
  unownedIdentities: number;
  healthyConnectors: number;
  mitigatedEdgeIds: string[];
  findingIds: string[];
  ruleOutcomes?: Record<string, 'PASS' | 'FAIL' | 'INCONCLUSIVE' | 'ERROR' | 'PENDING'>;
}

export function captureWorkspaceSnapshot(params: {
  label: string;
  nodes: GraphNode[];
  edges: GraphEdge[];
  findings: ExposureFinding[];
  rules: PathSpecRule[];
  latestResults: Record<string, PathSpecExecutionResult>;
  integrations: IntegrationConnector[];
  mitigatedEdgeIds: string[];
}): WorkspaceSnapshotRecord {
  const {
    label,
    nodes,
    edges,
    findings,
    rules,
    latestResults,
    integrations,
    mitigatedEdgeIds,
  } = params ?? {};
  const labelText = label ?? '';
  const nodeList = (nodes ?? []).filter(Boolean);
  const edgeList = (edges ?? []).filter(Boolean);
  const findingList = ((findings ?? []).filter(Boolean)).filter(
    (f) => f.status !== 'resolved_sim',
  );
  const ruleList = (rules ?? []).filter(Boolean);
  const resultMap = latestResults ?? {};
  const integrationList = (integrations ?? []).filter(Boolean);
  const mitigatedList = mitigatedEdgeIds ?? [];
  const meanRiskScore =
    findingList.length > 0
      ? Math.round(
          findingList.reduce((acc, f) => acc + (f.risk?.totalScore ?? 0), 0) / findingList.length,
        )
      : 0;
  const ruleOutcomes: Record<
    string,
    'PASS' | 'FAIL' | 'INCONCLUSIVE' | 'ERROR' | 'PENDING'
  > = {};
  for (const r of ruleList) {
    ruleOutcomes[r.id] = resultMap[r.id]?.outcome ?? 'PENDING';
  }
  return {
    id: `snap-${Date.now().toString(36)}-${(snapSerial += 1).toString(36)}`,
    label: labelText.trim() || 'Posture Snapshot',
    capturedAt: new Date().toISOString(),
    nodeCount: nodeList.length,
    edgeCount: edgeList.length,
    openFindingsCount: findingList.length,
    meanRiskScore,
    passingPathSpecs: ruleList.filter((r) => resultMap[r.id]?.outcome === 'PASS').length,
    totalPathSpecs: ruleList.length,
    unownedIdentities: nodeList.filter((n) => n.kind === 'identity' && !n.owner).length,
    healthyConnectors: integrationList.filter((c) => c.status === 'connected').length,
    mitigatedEdgeIds: [...mitigatedList],
    findingIds: findingList.map((f) => f.id),
    ruleOutcomes,
  };
}

export interface SnapshotDiffSummary {
  findingsDelta: number;
  riskDelta: number;
  passingRulesDelta: number;
  unownedDelta: number;
  connectorsDelta: number;
  mitigationsDelta: number;
  resolvedFindingIds: string[];
  newFindingIds: string[];
  newlyAddedMitigations: string[];
  newlyFailingRules: string[];
  newlyPassingRules: string[];
}

export function diffWorkspaceSnapshots(
  baseline: WorkspaceSnapshotRecord,
  target: WorkspaceSnapshotRecord,
): SnapshotDiffSummary {
  const base = baseline ?? ({} as WorkspaceSnapshotRecord);
  const tgt = target ?? ({} as WorkspaceSnapshotRecord);
  const baseFindingIds = base.findingIds ?? [];
  const tgtFindingIds = tgt.findingIds ?? [];
  const baseMitigations = base.mitigatedEdgeIds ?? [];
  const tgtMitigations = tgt.mitigatedEdgeIds ?? [];
  const resolvedFindingIds = baseFindingIds.filter((id) => !tgtFindingIds.includes(id));
  const newFindingIds = tgtFindingIds.filter((id) => !baseFindingIds.includes(id));
  const newlyAddedMitigations = tgtMitigations.filter((id) => !baseMitigations.includes(id));
  const baseRules = base.ruleOutcomes ?? {};
  const tgtRules = tgt.ruleOutcomes ?? {};
  const ruleIds = Array.from(new Set([...Object.keys(baseRules), ...Object.keys(tgtRules)]));
  const newlyFailingRules = ruleIds.filter(
    (id) => tgtRules[id] === 'FAIL' && baseRules[id] !== 'FAIL',
  );
  const newlyPassingRules = ruleIds.filter(
    (id) => tgtRules[id] === 'PASS' && baseRules[id] !== 'PASS',
  );

  return {
    findingsDelta: (tgt.openFindingsCount ?? 0) - (base.openFindingsCount ?? 0),
    riskDelta: (tgt.meanRiskScore ?? 0) - (base.meanRiskScore ?? 0),
    passingRulesDelta: (tgt.passingPathSpecs ?? 0) - (base.passingPathSpecs ?? 0),
    unownedDelta: (tgt.unownedIdentities ?? 0) - (base.unownedIdentities ?? 0),
    connectorsDelta: (tgt.healthyConnectors ?? 0) - (base.healthyConnectors ?? 0),
    mitigationsDelta: tgtMitigations.length - baseMitigations.length,
    resolvedFindingIds,
    newFindingIds,
    newlyAddedMitigations,
    newlyFailingRules,
    newlyPassingRules,
  };
}

export interface PlatformCapabilityEntry {
  id: string;
  name: string;
  pillar:
    | 'Identity Hygiene'
    | 'AI & MCP Governance'
    | 'Path & Graph Analytics'
    | 'Zero-Trust Controls'
    | 'Automation & SOAR'
    | 'Audit & Forensics';
  description: string;
  targetPage:
    | 'overview'
    | 'telemetry-3d'
    | 'config-wizard'
    | 'onboarding'
    | 'capabilities'
    | 'identities'
    | 'thread-map'
    | 'exposure-paths'
    | 'counterfactual'
    | 'pathspec'
    | 'findings'
    | 'remediation'
    | 'evidence'
    | 'integrations'
    | 'reports'
    | 'admin';
  targetTab?: 'directory' | 'hunts' | 'compliance' | 'iac' | 'alerts' | 'snapshots';
}

export const PLATFORM_CAPABILITY_CATALOG: PlatformCapabilityEntry[] = [
  // Identity Hygiene (10)
  { id: 'cap-shadow-admin', name: 'Shadow Admin Privilege Scanner', pillar: 'Identity Hygiene', description: 'Identifies non-human accounts holding administrative rights.', targetPage: 'capabilities', targetTab: 'directory' },
  { id: 'cap-stale-drift', name: 'Departed & Stale Account Detector', pillar: 'Identity Hygiene', description: 'Flags expired tokens and orphaned identities with live edges.', targetPage: 'capabilities', targetTab: 'hunts' },
  { id: 'cap-bulk-owner', name: 'Bulk Identity Owner Assignment', pillar: 'Identity Hygiene', description: 'Assign engineering stewards to unowned accounts in real time.', targetPage: 'capabilities', targetTab: 'hunts' },
  { id: 'cap-unowned-hunt', name: 'Unowned Account Hygiene Filter', pillar: 'Identity Hygiene', description: 'Isolates all identities missing accountability metadata.', targetPage: 'identities' },
  { id: 'cap-watchlist', name: 'High-Value Identity Watchlist', pillar: 'Identity Hygiene', description: 'Pin crown accounts and AI agents for rapid triage monitoring.', targetPage: 'capabilities', targetTab: 'alerts' },
  { id: 'cap-external-audit', name: 'External Vendor Access Matrix', pillar: 'Identity Hygiene', description: 'Enumerates third-party contractors and B2B federation paths.', targetPage: 'capabilities', targetTab: 'hunts' },
  { id: 'cap-oauth-scope', name: 'OAuth Write-Scope Auditor', pillar: 'Identity Hygiene', description: 'Surfaces connected SaaS OAuth apps holding write or export scopes.', targetPage: 'capabilities', targetTab: 'directory' },
  { id: 'cap-identity-csv', name: 'Identity Universe CSV Exporter', pillar: 'Identity Hygiene', description: 'Exports filtered risk scores and ownership tables to CSV.', targetPage: 'identities' },
  { id: 'cap-rbac-sim', name: '5-Persona RBAC Role Switcher', pillar: 'Identity Hygiene', description: 'Test least-privilege views as CISO, Engineer, Auditor, or Observer.', targetPage: 'admin' },
  { id: 'cap-team-invite', name: 'Operator Onboarding & Invites', pillar: 'Identity Hygiene', description: 'Invite collaborators with pre-bound RBAC tenant roles.', targetPage: 'onboarding' },

  // AI & MCP Governance (9)
  { id: 'cap-agent-map', name: 'AI Agent Delegation Cartography', pillar: 'AI & MCP Governance', description: 'Visualizes spawned sub-agents and inherited LLM credentials.', targetPage: 'thread-map' },
  { id: 'cap-mcp-fanout', name: 'MCP Server Fan-Out Analyzer', pillar: 'AI & MCP Governance', description: 'Detects MCP tool bridges reaching multiple sensitive stores.', targetPage: 'capabilities', targetTab: 'directory' },
  { id: 'cap-mcp-allowlist', name: 'MCP Tool Allowlist Synthesizer', pillar: 'AI & MCP Governance', description: 'Generates strict JSON MCP resource deny/allow manifests.', targetPage: 'capabilities', targetTab: 'iac' },
  { id: 'cap-ai-analyst', name: 'Tool-Grounded AI Security Analyst', pillar: 'AI & MCP Governance', description: 'Ask read-only Gemini reasoning grounded on live topology.', targetPage: 'overview' },
  { id: 'cap-nist-ai', name: 'NIST AI RMF 1.0 Readiness Mapper', pillar: 'AI & MCP Governance', description: 'Scores GOVERN, MAP, and MANAGE controls against live agents.', targetPage: 'capabilities', targetTab: 'compliance' },
  { id: 'cap-eu-ai-act', name: 'EU AI Act Article 9/12/15 Evaluator', pillar: 'AI & MCP Governance', description: 'Maps blast-radius containment and traceability to EU AI Act.', targetPage: 'capabilities', targetTab: 'compliance' },
  { id: 'cap-agent-pathspec', name: 'AI Agent Reachability Assertions', pillar: 'AI & MCP Governance', description: 'Proves AI assistants cannot mutate production ledger assets.', targetPage: 'pathspec' },
  { id: 'cap-agent-report', name: 'AI Agent & MCP Executive Dossier', pillar: 'AI & MCP Governance', description: 'Printable briefing covering autonomous delegations and bridges.', targetPage: 'reports' },
  { id: 'cap-unowned-ai', name: 'Orphaned Sub-Agent Elevated Alert', pillar: 'AI & MCP Governance', description: 'Auto-flags unowned AI runtimes reaching production stores.', targetPage: 'capabilities', targetTab: 'directory' },

  // Path & Graph Analytics (10)
  { id: 'cap-3d-mesh', name: 'Three.js 3D Spatial Service Mesh', pillar: 'Path & Graph Analytics', description: 'Interactive 3D glowing pylons showing real-time node health.', targetPage: 'telemetry-3d' },
  { id: 'cap-streaming-perf', name: 'Live RPS, Latency & Error Stream', pillar: 'Path & Graph Analytics', description: 'Streaming SVG area charts synced to service topology state.', targetPage: 'telemetry-3d' },
  { id: 'cap-bounded-bfs', name: 'Bounded Multi-Hop Path Discovery', pillar: 'Path & Graph Analytics', description: 'Enumerates indirect chains up to configurable depth limits.', targetPage: 'exposure-paths' },
  { id: 'cap-8factor-risk', name: 'Transparent 8-Factor Risk Scoring', pillar: 'Path & Graph Analytics', description: 'Decomposes path risk across sensitivity, hops, ownership & controls.', targetPage: 'findings' },
  { id: 'cap-circular-loop', name: 'Circular Trust Loop Detector', pillar: 'Path & Graph Analytics', description: 'Breaks mutual AssumeRole loops before traversal stalls.', targetPage: 'capabilities', targetTab: 'directory' },
  { id: 'cap-chokepoints', name: 'Betweenness Chokepoint Identifier', pillar: 'Path & Graph Analytics', description: 'Finds single bridge edges driving multiple critical findings.', targetPage: 'capabilities', targetTab: 'directory' },
  { id: 'cap-saved-hunts', name: '8-Playbook Threat Hunt Library', pillar: 'Path & Graph Analytics', description: '1-click curated graph queries with live node risk ranking.', targetPage: 'capabilities', targetTab: 'hunts' },
  { id: 'cap-custom-query', name: 'Custom Multi-Filter Graph Query', pillar: 'Path & Graph Analytics', description: 'Filter by kind, environment, risk floor, ownership & state.', targetPage: 'capabilities', targetTab: 'hunts' },
  { id: 'cap-blast-radius', name: 'Compromise Blast-Radius Explorer', pillar: 'Path & Graph Analytics', description: 'Inspect all downstream assets reachable from any compromised node.', targetPage: 'counterfactual' },
  { id: 'cap-quick-jump', name: 'Global Command Palette (⌘K)', pillar: 'Path & Graph Analytics', description: 'Jump instantly to any identity, rule, view, or threat hunt.', targetPage: 'overview' },

  // Zero-Trust Controls (10)
  { id: 'cap-counterfactual', name: 'Non-Destructive Edge Cut Lab', pillar: 'Zero-Trust Controls', description: 'Test removing edges safely before modifying live cloud IAM.', targetPage: 'counterfactual' },
  { id: 'cap-preservation', name: 'Business Preservation Verification', pillar: 'Zero-Trust Controls', description: 'Guarantees fixes never sever legitimate staging/reporting flows.', targetPage: 'pathspec' },
  { id: 'cap-cross-env', name: 'Cross-Environment Bleed Guard', pillar: 'Zero-Trust Controls', description: 'Detects dev/staging workloads reaching production boundaries.', targetPage: 'capabilities', targetTab: 'directory' },
  { id: 'cap-expired-edges', name: 'Expired Grant Enforcement Scanner', pillar: 'Zero-Trust Controls', description: 'Catches stale grants still active past expiration dates.', targetPage: 'capabilities', targetTab: 'directory' },
  { id: 'cap-tf-export', name: 'Terraform IAM Policy Synthesizer', pillar: 'Zero-Trust Controls', description: 'Generates AWS IAM deny policies from counterfactual cuts.', targetPage: 'capabilities', targetTab: 'iac' },
  { id: 'cap-opa-export', name: 'OPA Rego Policy Generator', pillar: 'Zero-Trust Controls', description: 'Outputs Rego admission guardrails blocking critical bridge edges.', targetPage: 'capabilities', targetTab: 'iac' },
  { id: 'cap-k8s-netpol', name: 'Kubernetes NetworkPolicy Generator', pillar: 'Zero-Trust Controls', description: 'Generates egress isolation YAML for MCP bridge pods.', targetPage: 'capabilities', targetTab: 'iac' },
  { id: 'cap-sod-approval', name: 'Separation of Duties Gate', pillar: 'Zero-Trust Controls', description: 'Prevents self-approval by enforcing CISO/Owner peer sign-off.', targetPage: 'remediation' },
  { id: 'cap-idempotent-apply', name: 'Idempotent Fix & Rollback Plans', pillar: 'Zero-Trust Controls', description: 'Tracks approval expiry windows and exact rollback instructions.', targetPage: 'remediation' },
  { id: 'cap-fault-inject', name: '3D Latency & Bridge Fault Injector', pillar: 'Zero-Trust Controls', description: 'Test live mesh resiliency by injecting spikes and bridge breaks.', targetPage: 'telemetry-3d' },

  // Automation & SOAR (10)
  { id: 'cap-setup-wizard', name: '4-Step Zero-Trust Setup Wizard', pillar: 'Automation & SOAR', description: 'Glassmorphic tenant, connector & policy onboarding workflow.', targetPage: 'config-wizard' },
  { id: 'cap-gh-ci', name: 'GitHub Actions PathSpec CI Generator', pillar: 'Automation & SOAR', description: 'Exports CI workflow running PathSpec reachability checks on PRs.', targetPage: 'capabilities', targetTab: 'iac' },
  { id: 'cap-alert-rules', name: 'Custom Posture Alert Rule Builder', pillar: 'Automation & SOAR', description: 'Define automated threshold alerts routed to Slack/PagerDuty.', targetPage: 'capabilities', targetTab: 'alerts' },
  { id: 'cap-alert-triage', name: 'Live Alert Queue & Triage Drawer', pillar: 'Automation & SOAR', description: 'Acknowledge, resolve, or jump from triggered workspace alerts.', targetPage: 'capabilities', targetTab: 'alerts' },
  { id: 'cap-webhook-hmac', name: 'HMAC-Signed SOAR Webhook Tester', pillar: 'Automation & SOAR', description: 'Generates & signs live Slack/SIEM JSON payloads.', targetPage: 'capabilities', targetTab: 'alerts' },
  { id: 'cap-conn-repair', name: '1-Click Degraded Connector Repair', pillar: 'Automation & SOAR', description: 'Restores expired connector auth scopes back to full coverage.', targetPage: 'integrations' },
  { id: 'cap-json-import', name: 'Custom Graph JSON Bundle Importer', pillar: 'Automation & SOAR', description: 'Ingest bespoke nodes and edges directly inside Integrations.', targetPage: 'integrations' },
  { id: 'cap-onboarding-hub', name: 'Interactive 10-Step User Onboarding', pillar: 'Automation & SOAR', description: 'Role-tailored Day-1 checklist, starter missions & tour.', targetPage: 'onboarding' },
  { id: 'cap-guided-tour', name: 'Cross-Page Guided Spotlight Tour', pillar: 'Automation & SOAR', description: 'Interactive 7-stage walkthrough bar navigating core modules.', targetPage: 'onboarding' },
  { id: 'cap-shortcut-hud', name: 'Keyboard Shortcuts & Theme Switcher', pillar: 'Automation & SOAR', description: 'Press ? for quick shortcuts or switch Copper/Cyan/Emerald accents.', targetPage: 'overview' },

  // Audit & Forensics (11)
  { id: 'cap-evidence-vault', name: 'Tamper-Evident Evidence Vault', pillar: 'Audit & Forensics', description: 'Browse hash-chained observation, simulation & PathSpec artifacts.', targetPage: 'evidence' },
  { id: 'cap-soc2', name: 'SOC 2 Type II Automated Control Matrix', pillar: 'Audit & Forensics', description: 'Evaluates CC6/CC7 criteria directly against live rules & logs.', targetPage: 'capabilities', targetTab: 'compliance' },
  { id: 'cap-iso27001', name: 'ISO/IEC 27001:2022 Readiness Mapper', pillar: 'Audit & Forensics', description: 'Scores Annex A.5 & A.8 identity governance controls live.', targetPage: 'capabilities', targetTab: 'compliance' },
  { id: 'cap-snap-capture', name: 'Point-in-Time Posture Snapshots', pillar: 'Audit & Forensics', description: 'Capture named graph, risk & PathSpec posture checkpoints.', targetPage: 'capabilities', targetTab: 'snapshots' },
  { id: 'cap-snap-diff', name: 'Time-Machine Snapshot Diff Engine', pillar: 'Audit & Forensics', description: 'Compare any two snapshots for risk, finding & PathSpec deltas.', targetPage: 'capabilities', targetTab: 'snapshots' },
  { id: 'cap-md-brief', name: 'Executive Markdown Architecture Brief', pillar: 'Audit & Forensics', description: 'Synthesizes stakeholder-ready Markdown exposure summaries.', targetPage: 'capabilities', targetTab: 'iac' },
  { id: 'cap-7-reports', name: '7-Template Executive Report Studio', pillar: 'Audit & Forensics', description: 'Print-light mode + JSON/CSV export across 7 report domains.', targetPage: 'reports' },
  { id: 'cap-firestore-sync', name: 'Firestore Multi-Tenant Cloud Sync', pillar: 'Audit & Forensics', description: 'Persists custom workspaces, rules, simulations & audit trails.', targetPage: 'admin' },
  { id: 'cap-secret-redact', name: 'Credential Token Redaction Engine', pillar: 'Audit & Forensics', description: 'Masks API keys, AWS credentials & bearer tokens pre-export.', targetPage: 'evidence' },
  { id: 'cap-prompt-guard', name: 'Prompt Injection Metadata Sanitizer', pillar: 'Audit & Forensics', description: 'Neutralizes adversarial directives embedded in node tags.', targetPage: 'evidence' },
  { id: 'cap-compliance-json', name: 'Compliance Attestation Bundle Export', pillar: 'Audit & Forensics', description: 'Downloads full multi-framework control assessment JSON.', targetPage: 'capabilities', targetTab: 'compliance' },
];
