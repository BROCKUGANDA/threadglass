import test from 'node:test';
import assert from 'node:assert/strict';
import {
  evaluatePathSpecRule,
  formatPathSpecCliReport,
  parseAndValidatePathSpecYaml,
  simulateRemediationAndVerify,
} from './pathspec';
import { SEED_EDGES, SEED_KNOWN_EVIDENCE_IDS, SEED_NODES, SEED_PATHSPEC_RULES } from './seed';

test('parseAndValidatePathSpecYaml validates valid rules and rejects malformed or unsafe YAML', () => {
  const valid = parseAndValidatePathSpecYaml(SEED_PATHSPEC_RULES[0].yaml);
  assert.equal(valid.valid, true);
  assert.equal(valid.rule?.id, 'deny-reporting-agent-prod-ledger');

  const empty = parseAndValidatePathSpecYaml('');
  assert.equal(empty.valid, false);

  const badSchema = parseAndValidatePathSpecYaml(`
id: bad rule with spaces!
name: x
version: 1
subject:
  identity: a
target:
  resource: b
condition:
  type: unreachable
  maximum_hops: 99
severity: critical
`);
  assert.equal(badSchema.valid, false);
  assert.ok(badSchema.errors.length >= 1);
});

test('evaluatePathSpecRule returns FAIL on prohibited indirect path and INCONCLUSIVE when evidence is missing', () => {
  const rule = SEED_PATHSPEC_RULES[0]; // deny-reporting-agent-prod-ledger
  const res = evaluatePathSpecRule(rule, SEED_NODES, SEED_EDGES);
  assert.equal(res.outcome, 'FAIL');
  assert.ok(res.pathsFound.length >= 1);
  assert.ok(res.candidateBreakEdgeIds.includes('edge-flagship-3-bridge'));

  // Missing evidence check: if an edge touching subject lacks evidence and no path exists
  const cleanEdgesWithMissingEvidence = SEED_EDGES
    .filter((e) => e.id !== 'edge-flagship-3-bridge')
    .map((e) =>
      e.source === 'nexus-reporting-agent' ? { ...e, evidenceId: null } : e,
    );
  const inconclusive = evaluatePathSpecRule(rule, SEED_NODES, cleanEdgesWithMissingEvidence);
  assert.equal(inconclusive.outcome, 'INCONCLUSIVE');
});

test('simulateRemediationAndVerify proves path is blocked AND legitimate reporting access is preserved', () => {
  const targetRule = SEED_PATHSPEC_RULES[0];
  const preservationRule = SEED_PATHSPEC_RULES.find(
    (r) => r.id === 'allow-reporting-agent-staging-mart',
  )!;

  const verification = simulateRemediationAndVerify(
    targetRule,
    [preservationRule],
    SEED_NODES,
    SEED_EDGES,
    ['edge-flagship-3-bridge'],
    'remove_edge',
    SEED_KNOWN_EVIDENCE_IDS,
  );

  assert.equal(verification.before.outcome, 'FAIL');
  assert.equal(verification.after.outcome, 'PASS');
  assert.equal(verification.allPreserved, true);
  assert.equal(verification.remediationVerified, true);

  // Breaking edge-legit-2 (bi-read-replica-proxy -> staging-analytics-mart) severs all legitimate paths!
  const badFix = simulateRemediationAndVerify(
    targetRule,
    [preservationRule],
    SEED_NODES,
    SEED_EDGES,
    ['edge-flagship-3-bridge', 'edge-legit-2'],
    'remove_edge',
    SEED_KNOWN_EVIDENCE_IDS,
  );
  assert.equal(badFix.after.outcome, 'PASS');
  assert.equal(badFix.allPreserved, false);
  assert.equal(badFix.remediationVerified, false);
});

test('formatPathSpecCliReport outputs deterministic CI exit codes', () => {
  const results = SEED_PATHSPEC_RULES.map((r) =>
    evaluatePathSpecRule(r, SEED_NODES, SEED_EDGES),
  );
  const cli = formatPathSpecCliReport('test', results);
  assert.equal(cli.exitCode, 1);
  assert.equal(cli.summary.total, 5);
  assert.ok(cli.summary.failed >= 2);
});

test('edge cases: every seed rule YAML parses and reachable rules stay INCONCLUSIVE on missing evidence', () => {
  for (const rule of SEED_PATHSPEC_RULES) {
    const parsed = parseAndValidatePathSpecYaml(rule.yaml);
    assert.equal(parsed.valid, true, `seed rule ${rule.id} YAML must parse`);
  }

  const rejected = parseAndValidatePathSpecYaml('id: rr-valid\nname: n\nversion: 1\nsubject:\n  identity: i\ntarget:\n  resource: r\ncondition:\n  type: unreachable\n  maximum_hops: 0\nseverity: critical\n');
  assert.equal(rejected.valid, false);

  const preservationRule = SEED_PATHSPEC_RULES.find((r) => r.id === 'allow-reporting-agent-staging-mart')!;
  const broken = simulateRemediationAndVerify(
    SEED_PATHSPEC_RULES[0],
    [preservationRule],
    SEED_NODES,
    SEED_EDGES.map((e) => ({ ...e, evidenceId: e.source === 'nexus-reporting-agent' ? null : e.evidenceId })),
    ['edge-flagship-3-bridge', 'edge-legit-1', 'edge-legit-2', 'edge-legit-3', 'edge-legit-4'],
    'remove_edge',
    SEED_KNOWN_EVIDENCE_IDS,
  );
  const preservationResult = broken.preservationResults[0].result;
  assert.equal(preservationResult.outcome, 'INCONCLUSIVE');
});
