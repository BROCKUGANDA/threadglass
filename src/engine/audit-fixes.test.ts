import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSignedWebhookPayload,
  captureWorkspaceSnapshot,
  diffWorkspaceSnapshots,
  evaluateAlertRules,
  evaluateComplianceFrameworks,
  executeThreatHuntQuery,
  generatePolicyArtifact,
  verifySignedWebhookPayload,
  DEFAULT_ALERT_RULES,
} from './capabilities';
import {
  evaluatePathSpecRule,
  parseAndValidatePathSpecYaml,
  simulateRemediationAndVerify,
} from './pathspec';
import { calculateNodeRisk, deriveFindingsFromGraph } from './risk';
import {
  SEED_EDGES,
  SEED_INTEGRATIONS,
  SEED_KNOWN_EVIDENCE_IDS,
  SEED_NODES,
  SEED_PATHSPEC_RULES,
  SEED_REMEDIATIONS,
  NORTHSTAR_WORKSPACE,
  buildSeedEvidenceAndAudit,
} from './seed';
import {
  GraphEdge,
  GraphNode,
  PathSpecRule,
} from './types';

const mkNode = (
  id: string,
  kind: 'identity' | 'resource' = 'identity',
  overrides: Partial<GraphNode> = {},
): GraphNode => ({
  id,
  kind,
  displayName: id,
  category: kind === 'resource' ? 'database' : 'human',
  provider: 'test',
  externalId: id,
  owner: 'owner@example.com',
  environment: 'production',
  accountState: 'active',
  privilegeLevel: 'standard',
  permissions: [],
  applications: [],
  lastObservedAt: '2026-01-01T00:00:00Z',
  lastActivityAt: null,
  evidenceIds: [],
  riskIndicators: [],
  isSyntheticDemo: true,
  ...overrides,
});

const mkEdge = (
  id: string,
  source: string,
  target: string,
  overrides: Partial<GraphEdge> = {},
): GraphEdge => ({
  id,
  source,
  target,
  type: 'CONNECTS_TO',
  permissionScope: 'read',
  environment: 'production',
  evidenceId: 'ev',
  createdAt: '2026-01-01T00:00:00Z',
  expiresAt: null,
  lastObservedAt: '2026-01-01T00:00:00Z',
  owner: null,
  confidence: 'confirmed',
  sourceSystem: 'test',
  isDirect: true,
  ...overrides,
});

test('compliance controls use real rule ids, fix zero-connector and ISO A.5.15 edge cases', () => {
  const findings = deriveFindingsFromGraph(SEED_NODES, SEED_EDGES, []);
  const latestResults = Object.fromEntries(
    SEED_PATHSPEC_RULES.map((r) => [
      r.id,
      evaluatePathSpecRule(r, SEED_NODES, SEED_EDGES, {
        knownEvidenceIds: SEED_KNOWN_EVIDENCE_IDS as Set<string>,
      }),
    ]),
  );
  const base = evaluateComplianceFrameworks({
    nodes: SEED_NODES,
    findings,
    rules: SEED_PATHSPEC_RULES,
    latestResults,
    integrations: [],
    remediations: SEED_REMEDIATIONS,
    evidence: buildSeedEvidenceAndAudit().evidence,
    mitigatedEdgeIds: [],
  });
  const nist = base.find((f) => f.id === 'nist_ai')!;
  const manage = nist.controls.find((c) => c.controlId === 'MANAGE-2.2')!;
  // The seeded deny rule currently evaluates FAIL; the control must react to it, not a nonexistent id.
  assert.equal(latestResults['deny-reporting-agent-prod-ledger'].outcome, 'FAIL');
  assert.equal(manage.status, 'FAIL');
  assert.match(manage.evidenceSummary, /deny-reporting-agent-prod-ledger/);
  assert.notEqual(
    nist.controls.find((c) => c.controlId === 'MAP-2.3')?.status,
    undefined,
  );

  const soc = base.find((f) => f.id === 'soc2')!;
  assert.equal(soc.controls.find((c) => c.controlId === 'CC7.2')?.status, 'PARTIAL');

  const isoNoCritical = evaluateComplianceFrameworks({
    nodes: SEED_NODES,
    findings: [],
    rules: SEED_PATHSPEC_RULES,
    latestResults,
    integrations: SEED_INTEGRATIONS,
    remediations: SEED_REMEDIATIONS,
    evidence: buildSeedEvidenceAndAudit().evidence,
    mitigatedEdgeIds: ['edge-flagship-3-bridge'],
  }).find((f) => f.id === 'iso27001')!;
  assert.equal(isoNoCritical.controls.find((c) => c.controlId === 'A.5.15')?.status, 'PASS');

  const mitigatedResults = Object.fromEntries(
    SEED_PATHSPEC_RULES.map((r) => [
      r.id,
      evaluatePathSpecRule(r, SEED_NODES, SEED_EDGES, {
        mitigatedEdgeIds: ['edge-flagship-3-bridge'],
        knownEvidenceIds: SEED_KNOWN_EVIDENCE_IDS as Set<string>,
      }),
    ]),
  );
  const nistFixed = evaluateComplianceFrameworks({
    nodes: SEED_NODES,
    findings: [],
    rules: SEED_PATHSPEC_RULES,
    latestResults: mitigatedResults,
    integrations: SEED_INTEGRATIONS,
    remediations: SEED_REMEDIATIONS,
    evidence: buildSeedEvidenceAndAudit().evidence,
    mitigatedEdgeIds: ['edge-flagship-3-bridge'],
  }).find((f) => f.id === 'nist_ai')!;
  assert.equal(
    nistFixed.controls.find((c) => c.controlId === 'MANAGE-2.2')?.status,
    'PASS',
  );
});

test('webhook payloads are signed with verifiable HMAC-SHA256 and enforce replay tolerance', () => {
  const secret = 'webhook-signing-secret';
  const built = buildSignedWebhookPayload({
    tenantSlug: 'northstar',
    endpointUrl: 'https://hooks.slack.com/services/T/B/X',
    eventType: 'posture.drift.detected',
    findingsCount: 3,
    failingPathSpecs: 1,
    secret,
  });
  assert.equal(built.validUrl, true);
  assert.equal(built.signatureAlgorithm, 'hmac-sha256');
  const valid = verifySignedWebhookPayload({
    secret,
    payloadJson: built.payloadJson,
    signatureHeader: built.signatureHeader,
    nowSeconds: built.timestamp + 10,
  });
  assert.equal(valid.valid, true);
  const tampered = verifySignedWebhookPayload({
    secret,
    payloadJson: built.payloadJson.replace('posture.drift.detected', 'posture.drift.ignored'),
    signatureHeader: built.signatureHeader,
    nowSeconds: built.timestamp + 10,
  });
  assert.equal(tampered.valid, false);
  const wrongKey = verifySignedWebhookPayload({
    secret: 'other-secret',
    payloadJson: built.payloadJson,
    signatureHeader: built.signatureHeader,
    nowSeconds: built.timestamp + 10,
  });
  assert.equal(wrongKey.valid, false);
  const replayed = verifySignedWebhookPayload({
    secret,
    payloadJson: built.payloadJson,
    signatureHeader: built.signatureHeader,
    nowSeconds: built.timestamp + 1000,
  });
  assert.equal(replayed.valid, false);
});

test('policy artifacts sanitize tenant identifiers and filenames against injection/traversal', () => {
  const maliciousTenant = {
    ...NORTHSTAR_WORKSPACE,
    id: 't-evil',
    slug: '../../evil"slug',
    name: 'Evil\n"Tenant" ${inject}',
  };
  const findings = deriveFindingsFromGraph(SEED_NODES, SEED_EDGES, []);
  const formats = [
    'terraform_iam',
    'opa_rego',
    'k8s_rbac',
    'mcp_allowlist',
    'github_actions',
    'markdown_brief',
  ] as const;
  for (const format of formats) {
    const artifact = generatePolicyArtifact({
      format,
      tenant: maliciousTenant,
      findings,
      rules: SEED_PATHSPEC_RULES,
      mitigatedEdgeIds: ['edge-flagship-3-bridge'],
    });
    assert.match(artifact.filename, /^[a-z0-9_-]+[-.]/);
    assert.ok(!artifact.filename.includes('/') && !artifact.filename.includes('..'));
    assert.ok(!artifact.content.includes('../../evil'));
    assert.ok(!artifact.content.includes('Evil\n'));
  }
  const fallback = generatePolicyArtifact({
    format: 'bogus' as never,
    tenant: maliciousTenant,
    findings,
    rules: SEED_PATHSPEC_RULES,
    mitigatedEdgeIds: [],
  });
  assert.equal(fallback.language, 'markdown');
});

test('threat hunts never mutate filters, support scanner pivots, and treat blank owners as unowned', () => {
  const frozen: Parameters<typeof executeThreatHuntQuery>[2] = Object.freeze({
    kind: 'identity',
    category: 'ai_surface',
    environment: 'all',
    minRisk: 0,
    unownedOnly: true,
    staleOnly: false,
    searchText: '',
  });
  const matches = executeThreatHuntQuery(
    SEED_NODES,
    SEED_EDGES,
    frozen as Parameters<typeof executeThreatHuntQuery>[2],
  );
  assert.ok(matches.length >= 1);
  assert.ok(
    matches.every((m) =>
      ['ai_agent', 'agent_sub', 'mcp_server'].includes(m.node.category),
    ),
  );
  const pivot = executeThreatHuntQuery(SEED_NODES, SEED_EDGES, {
    kind: 'all',
    category: 'all',
    environment: 'all',
    minRisk: 0,
    unownedOnly: false,
    staleOnly: false,
    searchText: '',
    nodeIds: ['prod-customer-ledger', 'prod-treasury-vault'],
  });
  assert.deepEqual(
    pivot.map((m) => m.node.id).sort(),
    ['prod-customer-ledger', 'prod-treasury-vault'],
  );

  const blankOwnerNode = mkNode('blank-owner', 'identity', { owner: '   ' });
  const unownedOnly = executeThreatHuntQuery([blankOwnerNode], [], {
    kind: 'identity',
    category: 'all',
    environment: 'all',
    minRisk: 0,
    unownedOnly: true,
    staleOnly: false,
    searchText: '',
  });
  assert.equal(unownedOnly.length, 1);
});

test('alert rules support expired grants and mean risk score metrics', () => {
  const findings = deriveFindingsFromGraph(SEED_NODES, SEED_EDGES, []);
  const alerts = evaluateAlertRules({
    rules: [
      {
        id: 'r-risk',
        name: 'Mean risk high',
        metric: 'mean_risk_score',
        threshold: 50,
        severity: 'high',
        channel: 'webhook',
        enabled: true,
      },
      {
        id: 'r-expired',
        name: 'Expired grants active',
        metric: 'expired_grants',
        threshold: 1,
        severity: 'critical',
        channel: 'slack',
        enabled: true,
      },
    ],
    findings,
    pathspecRules: SEED_PATHSPEC_RULES,
    latestResults: {},
    nodes: SEED_NODES,
    integrations: SEED_INTEGRATIONS,
  });
  assert.equal(alerts.length, 2);
  assert.equal(DEFAULT_ALERT_RULES.length, 3);
});

test('snapshot capture/diff ignores resolved findings and reports new findings and rule deltas', () => {
  const { evidence } = buildSeedEvidenceAndAudit();
  assert.ok(evidence.length > 0);
  const findings = deriveFindingsFromGraph(SEED_NODES, SEED_EDGES, []);
  const latestResults = Object.fromEntries(
    SEED_PATHSPEC_RULES.map((r) => [
      r.id,
      evaluatePathSpecRule(r, SEED_NODES, SEED_EDGES, {
        knownEvidenceIds: SEED_KNOWN_EVIDENCE_IDS as Set<string>,
      }),
    ]),
  );
  const base = captureWorkspaceSnapshot({
    label: 'Base',
    nodes: SEED_NODES,
    edges: SEED_EDGES,
    findings,
    rules: SEED_PATHSPEC_RULES,
    latestResults,
    integrations: SEED_INTEGRATIONS,
    mitigatedEdgeIds: [],
  });
  const resolved = findings.map((f, i) =>
    i === 0 ? { ...f, status: 'resolved_sim' as const } : f,
  );
  const newExtra = {
    ...findings[0],
    id: 'finding-new-test',
    status: 'open' as const,
  };
  const after = captureWorkspaceSnapshot({
    label: 'After',
    nodes: SEED_NODES,
    edges: SEED_EDGES,
    findings: [...resolved, newExtra],
    rules: SEED_PATHSPEC_RULES,
    latestResults: {
      ...latestResults,
      'deny-reporting-agent-prod-ledger': {
        ...latestResults['deny-reporting-agent-prod-ledger'],
        outcome: 'PASS',
      },
    },
    integrations: SEED_INTEGRATIONS,
    mitigatedEdgeIds: ['edge-flagship-3-bridge'],
  });
  assert.ok(!after.findingIds.includes(findings[0].id));
  const diff = diffWorkspaceSnapshots(base, after);
  assert.ok(diff.resolvedFindingIds.includes(findings[0].id));
  assert.ok(diff.newFindingIds.includes('finding-new-test'));
  assert.equal(diff.newlyPassingRules.includes('deny-reporting-agent-prod-ledger'), true);
  assert.ok(diff.newlyAddedMitigations.includes('edge-flagship-3-bridge'));
});

test('node risk uses all weighted factors including wildcard scope and partial ownership', () => {
  const node = mkNode('svc-wild', 'identity', { category: 'service', owner: null });
  const readEdge = mkEdge('e1', 'svc-wild', 'db', { permissionScope: 'read' });
  const wildcardEdge = mkEdge('e2', 'svc-wild', 'db', {
    permissionScope: 'rds:*',
    type: 'ADMINISTERS',
    evidenceId: null,
    confidence: 'inferred',
  });
  const readRisk = calculateNodeRisk(node, [readEdge]);
  const wildRisk = calculateNodeRisk(node, [wildcardEdge]);
  assert.equal(wildRisk.controlStrength, 90);
  assert.ok(readRisk.controlStrength < wildRisk.controlStrength);
  assert.equal(wildRisk.evidenceFreshness, 60);
  assert.ok(wildRisk.totalScore >= readRisk.totalScore);
  for (const value of [
    wildRisk.privilegeSeverity,
    wildRisk.resourceSensitivity,
    wildRisk.hopScore,
    wildRisk.identityTrustLevel,
    wildRisk.exposureConditions,
    wildRisk.evidenceFreshness,
    wildRisk.ownershipQuality,
    wildRisk.controlStrength,
  ]) {
    assert.ok(value >= 0 && value <= 100);
  }
});

test('findings cover non-human identities and keep intermediate bridge recommendations', () => {
  const findings = deriveFindingsFromGraph(SEED_NODES, SEED_EDGES, []);
  const serviceOrigin = findings.find((f) => f.id.startsWith('finding-svc-etl-legacy-sync'));
  assert.ok(serviceOrigin, 'service/workload identities should also produce exposure findings');
  const flagship = findings.find(
    (f) => f.id === 'finding-nexus-reporting-agent-to-prod-customer-ledger',
  );
  assert.equal(flagship?.recommendedEdgeId, 'edge-flagship-3-bridge');
});

test('PathSpec rejects YAML anchors, errors disabled rules, and catches intermediate evidence gaps', () => {
  const anchorYaml = `id: deny-anchor
name: Test
version: 1
subject:
  identity: a
target:
  resource: d
condition:
  type: unreachable
  maximum_hops: 2
  environment: production
severity: high
`;
  assert.equal(parseAndValidatePathSpecYaml(anchorYaml).valid, true);
  const withAnchor = anchorYaml.replace('name: Test', 'name: &a Test\ndescription: *a');
  const parsedAnchor = parseAndValidatePathSpecYaml(withAnchor);
  assert.equal(parsedAnchor.valid, false);
  assert.match(parsedAnchor.errors.join(' '), /anchors|aliases/i);

  const disabledRule: PathSpecRule = {
    ...SEED_PATHSPEC_RULES[0],
    id: 'disabled-rule',
    enabled: false,
  };
  const disabledRes = evaluatePathSpecRule(disabledRule, SEED_NODES, SEED_EDGES);
  assert.equal(disabledRes.outcome, 'ERROR');
  assert.match(disabledRes.reason, /disabled/i);

  const nodes = [mkNode('a'), mkNode('b'), mkNode('c'), mkNode('d', 'resource')];
  const edges = [
    mkEdge('ab', 'a', 'b'),
    mkEdge('bc', 'b', 'c', { evidenceId: null }),
    mkEdge('cd', 'c', 'd'),
  ];
  const rule: PathSpecRule = {
    id: 'hop-2',
    name: 'Two hop isolation',
    version: 1,
    description: '',
    subject: { identity: 'a' },
    target: { resource: 'd' },
    condition: { type: 'unreachable', maximum_hops: 2, environment: 'production' },
    verification: { require_evidence: true, include_indirect_access: true },
    severity: 'high',
    enabled: true,
    yaml: '',
  };
  const missing = evaluatePathSpecRule(rule, nodes, edges);
  assert.equal(missing.outcome, 'INCONCLUSIVE');
  const confirmed = evaluatePathSpecRule(rule, nodes, [
    edges[0],
    { ...edges[1], evidenceId: 'ev-ok' },
    edges[2],
  ], { knownEvidenceIds: new Set(['ev', 'ev-ok']) });
  assert.equal(confirmed.outcome, 'PASS');
  // An evidence id outside the known collection is never credited.
  const unknown = evaluatePathSpecRule(rule, nodes, [
    edges[0],
    { ...edges[1], evidenceId: 'ev-fake' },
    edges[2],
  ]);
  assert.equal(unknown.outcome, 'INCONCLUSIVE');

  const remediation = simulateRemediationAndVerify(
    rule,
    [
      {
        ...rule,
        id: 'reachable-cd',
        subject: { identity: 'c' },
        condition: { type: 'reachable', maximum_hops: 2, environment: 'production' },
      },
    ],
    nodes,
    [edges[0], { ...edges[1], evidenceId: 'ev-ok' }, edges[2]],
    ['bc', 'cd'],
    'restrict_scope',
    new Set(['ev', 'ev-ok']),
  );
  assert.equal(remediation.action, 'restrict_scope');
  assert.equal(remediation.baselinePreservationPassed, true);
  assert.deepEqual(remediation.preservationRegressions, ['reachable-cd']);
  assert.equal(remediation.remediationVerified, false);
});
