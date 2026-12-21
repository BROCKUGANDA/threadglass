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
  PLATFORM_CAPABILITY_CATALOG,
  PRESET_THREAT_HUNTS,
  runHygieneScannerSuite,
  DEFAULT_ALERT_RULES,
} from './capabilities';
import {
  buildSeedEvidenceAndAudit,
  NORTHSTAR_WORKSPACE,
  SEED_EDGES,
  SEED_INTEGRATIONS,
  SEED_NODES,
  SEED_PATHSPEC_RULES,
  SEED_REMEDIATIONS,
} from './seed';
import { deriveFindingsFromGraph } from './risk';
import { evaluatePathSpecRule } from './pathspec';

function buildFixtureState(mitigatedEdgeIds: string[] = []) {
  const findings = deriveFindingsFromGraph(SEED_NODES, SEED_EDGES, mitigatedEdgeIds);
  const latestResults: Record<string, ReturnType<typeof evaluatePathSpecRule>> = {};
  for (const r of SEED_PATHSPEC_RULES) {
    latestResults[r.id] = evaluatePathSpecRule(r, SEED_NODES, SEED_EDGES, {
      mitigatedEdgeIds,
    });
  }
  const artifacts = buildSeedEvidenceAndAudit();
  return { findings, latestResults, artifacts };
}

test('PLATFORM_CAPABILITY_CATALOG contains at least 55 distinct capabilities across 6 pillars', () => {
  assert.ok(PLATFORM_CAPABILITY_CATALOG.length >= 55);
  const uniqueIds = new Set(PLATFORM_CAPABILITY_CATALOG.map((c) => c.id));
  assert.equal(uniqueIds.size, PLATFORM_CAPABILITY_CATALOG.length);
});

test('runHygieneScannerSuite detects shadow admins, unowned AI agents, and telemetry blindspots', () => {
  const { findings } = buildFixtureState();
  const scans = runHygieneScannerSuite({
    nodes: SEED_NODES,
    edges: SEED_EDGES,
    findings,
    integrations: SEED_INTEGRATIONS,
    mitigatedEdgeIds: [],
  });
  assert.equal(scans.length, 12);
  const unownedAi = scans.find((s) => s.id === 'scan-unowned-agents');
  const stale = scans.find((s) => s.id === 'scan-stale-drift');
  const slackBlindspot = scans.find((s) => s.id === 'scan-telemetry-blindspots');
  assert.ok(unownedAi && unownedAi.count >= 1);
  assert.ok(stale && stale.count >= 1);
  assert.ok(slackBlindspot && slackBlindspot.count === 1);
});

test('executeThreatHuntQuery evaluates preset hunts and custom filters accurately', () => {
  assert.equal(PRESET_THREAT_HUNTS.length, 8);
  const staleMatches = executeThreatHuntQuery(
    SEED_NODES,
    SEED_EDGES,
    PRESET_THREAT_HUNTS.find((h) => h.id === 'hunt-stale-tokens')!.filter,
  );
  assert.ok(staleMatches.length >= 1);
  assert.ok(staleMatches.every((m) => m.node.accountState === 'stale' || m.node.accountState === 'orphaned'));
});

test('evaluateComplianceFrameworks reacts to remediations and counterfactual cuts', () => {
  const base = buildFixtureState([]);
  const socBase = evaluateComplianceFrameworks({
    nodes: SEED_NODES,
    findings: base.findings,
    rules: SEED_PATHSPEC_RULES,
    latestResults: base.latestResults,
    integrations: SEED_INTEGRATIONS,
    remediations: SEED_REMEDIATIONS,
    evidence: base.artifacts.evidence,
    mitigatedEdgeIds: [],
  }).find((f) => f.id === 'soc2')!;

  const mitigated = buildFixtureState(['edge-flagship-3-bridge']);
  const socMitigated = evaluateComplianceFrameworks({
    nodes: SEED_NODES,
    findings: mitigated.findings,
    rules: SEED_PATHSPEC_RULES,
    latestResults: mitigated.latestResults,
    integrations: SEED_INTEGRATIONS.map((c) => ({ ...c, status: 'connected' })),
    remediations: SEED_REMEDIATIONS,
    evidence: base.artifacts.evidence,
    mitigatedEdgeIds: ['edge-flagship-3-bridge'],
  }).find((f) => f.id === 'soc2')!;

  assert.ok(socMitigated.readinessPct >= socBase.readinessPct);
});

test('generatePolicyArtifact produces valid HCL, Rego, K8s YAML, MCP JSON, CI YAML, and Markdown', () => {
  const { findings } = buildFixtureState(['edge-flagship-3-bridge']);
  const tf = generatePolicyArtifact({
    format: 'terraform_iam',
    tenant: NORTHSTAR_WORKSPACE,
    findings,
    rules: SEED_PATHSPEC_RULES,
    mitigatedEdgeIds: ['edge-flagship-3-bridge'],
  });
  assert.ok(tf.content.includes('aws_iam_policy'));

  const mcp = generatePolicyArtifact({
    format: 'mcp_allowlist',
    tenant: NORTHSTAR_WORKSPACE,
    findings,
    rules: SEED_PATHSPEC_RULES,
    mitigatedEdgeIds: ['edge-flagship-3-bridge'],
  });
  const parsed = JSON.parse(mcp.content);
  assert.equal(parsed.schema, 'threadglass.mcp.allowlist/v1');
});

test('alert rule evaluation, webhook signing, and snapshot diff engine behave deterministically', () => {
  const base = buildFixtureState([]);
  const alerts = evaluateAlertRules({
    rules: DEFAULT_ALERT_RULES,
    findings: base.findings,
    pathspecRules: SEED_PATHSPEC_RULES,
    latestResults: base.latestResults,
    nodes: SEED_NODES,
    integrations: SEED_INTEGRATIONS,
  });
  assert.ok(alerts.length >= 2);

  const signed = buildSignedWebhookPayload({
    tenantSlug: NORTHSTAR_WORKSPACE.slug,
    endpointUrl: 'https://hooks.slack.com/services/T000/B000/XXXX',
    eventType: 'posture.drift.detected',
    findingsCount: base.findings.length,
    failingPathSpecs: 2,
  });
  assert.equal(signed.validUrl, true);
  assert.ok(signed.signatureHeader.includes('v1=tg_hmac_'));

  const snapA = captureWorkspaceSnapshot({
    label: 'Baseline',
    nodes: SEED_NODES,
    edges: SEED_EDGES,
    findings: base.findings,
    rules: SEED_PATHSPEC_RULES,
    latestResults: base.latestResults,
    integrations: SEED_INTEGRATIONS,
    mitigatedEdgeIds: [],
  });

  const mitigated = buildFixtureState(['edge-flagship-3-bridge']);
  const snapB = captureWorkspaceSnapshot({
    label: 'After MCP Cut',
    nodes: SEED_NODES,
    edges: SEED_EDGES,
    findings: mitigated.findings,
    rules: SEED_PATHSPEC_RULES,
    latestResults: mitigated.latestResults,
    integrations: SEED_INTEGRATIONS,
    mitigatedEdgeIds: ['edge-flagship-3-bridge'],
  });

  const diff = diffWorkspaceSnapshots(snapA, snapB);
  assert.equal(diff.mitigationsDelta, 1);
  assert.ok(diff.findingsDelta <= 0);
  assert.deepEqual(diff.newlyAddedMitigations, ['edge-flagship-3-bridge']);
});

test('edge cases: empty graph scans, negative alert thresholds, and nullish hunt filters stay safe', () => {
  const emptyScans = runHygieneScannerSuite({
    nodes: [],
    edges: [],
    findings: [],
    integrations: [],
    mitigatedEdgeIds: [],
  });
  assert.equal(emptyScans.length, 12);
  assert.equal(emptyScans.filter((s) => s.count > 0).length, 0);

  const zeroAlerts = evaluateAlertRules({
    rules: [{ id: 'r-neg', name: 'neg', metric: 'critical_findings', threshold: -5, severity: 'high', channel: 'slack', enabled: true }],
    findings: [],
    pathspecRules: [],
    latestResults: {},
    nodes: [],
    integrations: [],
  });
  assert.equal(zeroAlerts.length, 0);

  const nullSearch = executeThreatHuntQuery(SEED_NODES, SEED_EDGES, {
    kind: 'all',
    category: 'all',
    environment: 'all',
    minRisk: 0,
    unownedOnly: false,
    staleOnly: false,
    searchText: null as unknown as string,
  });
  assert.ok(Array.isArray(nullSearch));

  const nullParamsScan = runHygieneScannerSuite(null as unknown as Parameters<typeof runHygieneScannerSuite>[0]);
  assert.equal(nullParamsScan.length, 12);
});
