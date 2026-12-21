import test from 'node:test';
import assert from 'node:assert/strict';
import { computeWorkspacePosture, estimateSnapshotPosture, postureGrade } from './posture';
import { SEED_EDGES, SEED_INTEGRATIONS, SEED_NODES, SEED_PATHSPEC_RULES } from './seed';
import { deriveFindingsFromGraph } from './risk';
import { evaluatePathSpecRule } from './pathspec';

function buildInput(mitigatedEdgeIds: string[] = []) {
  const activeEdges = SEED_EDGES.filter((e) => !mitigatedEdgeIds.includes(e.id));
  const findings = deriveFindingsFromGraph(SEED_NODES, SEED_EDGES, mitigatedEdgeIds);
  const latestResults = Object.fromEntries(
    SEED_PATHSPEC_RULES.map((r) => [
      r.id,
      evaluatePathSpecRule(r, SEED_NODES, SEED_EDGES, { mitigatedEdgeIds }),
    ]),
  );
  return {
    findings,
    rules: SEED_PATHSPEC_RULES,
    latestResults,
    nodes: SEED_NODES,
    edges: activeEdges,
    integrations: SEED_INTEGRATIONS,
  };
}

test('computeWorkspacePosture returns a bounded weighted breakdown', () => {
  const posture = computeWorkspacePosture(buildInput());
  assert.ok(posture.score >= 0 && posture.score <= 100);
  assert.equal(posture.factors.length, 4);
  const weightSum = posture.factors.reduce((acc, f) => acc + f.weight, 0);
  assert.ok(Math.abs(weightSum - 1) < 1e-9);
  assert.ok(posture.factors.every((f) => f.score >= 0 && f.score <= 100));
  assert.ok(['A', 'B', 'C', 'D', 'F'].includes(posture.grade));
});

test('mitigating an exposure edge improves posture score and grade mapping is monotonic', () => {
  const baseline = computeWorkspacePosture(buildInput());
  const mitigated = computeWorkspacePosture(buildInput(['edge-flagship-3-bridge']));
  assert.ok(mitigated.score > baseline.score);
  assert.ok(postureGrade(95).grade === 'A');
  assert.ok(postureGrade(0).grade === 'F');
});

test('posture handles empty inputs without NaN or throws', () => {
  const empty = computeWorkspacePosture({
    findings: [],
    rules: [],
    latestResults: {},
    nodes: [],
    edges: [],
    integrations: [],
  });
  assert.equal(empty.score, 60); // exposure 100*0.4 + hygiene 100*0.2
  assert.ok(Number.isFinite(empty.score));

  const nullish = computeWorkspacePosture(null as never);
  assert.ok(Number.isFinite(nullish.score));
  assert.ok(Number.isFinite(estimateSnapshotPosture({})));
});
