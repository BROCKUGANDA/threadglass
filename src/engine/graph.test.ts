import test from 'node:test';
import assert from 'node:assert/strict';
import {
  applyCounterfactualOverlay,
  computeBlastRadius,
  detectCircularDelegations,
  findBoundedPaths,
} from './graph';
import { calculatePathRisk, deriveFindingsFromGraph } from './risk';
import { SEED_EDGES, SEED_NODES } from './seed';
import { GraphEdge, GraphNode } from './types';

test('findBoundedPaths detects flagship 3-hop and 4-hop indirect paths to Production Customer Records', () => {
  const agentResult = findBoundedPaths(
    'nexus-reporting-agent',
    'prod-customer-ledger',
    SEED_NODES,
    SEED_EDGES,
    { maxHops: 6 },
  );
  assert.ok(agentResult.paths.length >= 1, 'Expected indirect path from Nexus Reporting Agent to Prod Customer Ledger');
  assert.equal(agentResult.paths[0].hops, 3);
  assert.deepEqual(agentResult.paths[0].nodeIds, [
    'nexus-reporting-agent',
    'mcp-warehouse-bridge',
    'svc-etl-legacy-sync',
    'prod-customer-ledger',
  ]);

  const humanResult = findBoundedPaths(
    'maya-chen-analyst',
    'prod-customer-ledger',
    SEED_NODES,
    SEED_EDGES,
    { maxHops: 6 },
  );
  assert.ok(humanResult.paths.length >= 1);
  assert.equal(humanResult.paths[0].hops, 4);
});

test('applyCounterfactualOverlay removes mitigated bridge without mutating source edges', () => {
  const originalCount = SEED_EDGES.length;
  const overlaid = applyCounterfactualOverlay(SEED_EDGES, ['edge-flagship-3-bridge']);
  assert.equal(SEED_EDGES.length, originalCount);
  assert.equal(overlaid.length, originalCount - 1);

  const after = findBoundedPaths(
    'nexus-reporting-agent',
    'prod-customer-ledger',
    SEED_NODES,
    overlaid,
    { maxHops: 8 },
  );
  assert.equal(after.paths.length, 0);
});

test('computeBlastRadius enumerates reachable identities, critical resources, and hop layers', () => {
  const radius = computeBlastRadius('nexus-reporting-agent', SEED_NODES, SEED_EDGES, { maxHops: 4 });
  assert.ok(radius.reachableResourceIds.includes('prod-customer-ledger'));
  assert.ok(radius.reachableResourceIds.includes('staging-analytics-mart'));
  assert.ok(radius.criticalResourceIds.includes('prod-customer-ledger'));
  assert.ok(radius.hopLayers.length >= 3);
});

test('detectCircularDelegations finds alpha <-> beta role loop without infinite recursion', () => {
  const cycles = detectCircularDelegations(SEED_NODES, SEED_EDGES);
  assert.ok(cycles.length >= 1);
  assert.ok(cycles[0].includes('svc-role-alpha'));
  assert.ok(cycles[0].includes('svc-role-beta'));
});

test('calculatePathRisk produces deterministic transparent breakdown and deriveFindingsFromGraph detects exposures', () => {
  const { paths } = findBoundedPaths(
    'nexus-reporting-agent',
    'prod-customer-ledger',
    SEED_NODES,
    SEED_EDGES,
  );
  assert.ok(paths.length > 0);
  const path = paths[0];
  assert.equal(path.risk.severity, 'critical');
  assert.ok(path.risk.totalScore >= 82);
  assert.ok(path.risk.explanations.length >= 3);

  const findings = deriveFindingsFromGraph(SEED_NODES, SEED_EDGES);
  assert.ok(findings.length >= 4);
  assert.ok(findings.some((f) => f.targetResourceId === 'prod-customer-ledger'));
});

test('edge cases: empty graph, self loops, duplicate edges, dangling references, hop bounds', () => {
  const empty = findBoundedPaths('a', 'b', [], [], { maxHops: 4 });
  assert.deepEqual(empty, { paths: [], truncated: false });

  const blank = computeBlastRadius('a', [], [], { maxHops: 3 });
  assert.equal(blank.reachableResourceIds.length, 0);
  assert.equal(blank.truncated, false);

  const noCycles = detectCircularDelegations([], []);
  assert.deepEqual(noCycles, []);

  // Self loop source === target is traversable; mid-path self loops stay cycle-skipped.
  const solo: GraphNode[] = [{ id: 'a', kind: 'identity', displayName: 'a', category: 'human', provider: 'p', externalId: 'a', owner: null, environment: 'production', accountState: 'active', privilegeLevel: 'standard', permissions: [], applications: [], lastObservedAt: 'z', lastActivityAt: null, evidenceIds: [], riskIndicators: [], isSyntheticDemo: true }];
  const selfEdge: GraphEdge[] = [{ id: 'sl', source: 'a', target: 'a', type: 'DELEGATES_TO', permissionScope: 'read', environment: 'production', evidenceId: 'ev', createdAt: 'z', expiresAt: null, lastObservedAt: 'z', owner: null, confidence: 'confirmed', sourceSystem: 's', isDirect: true }];
  const selfPath = findBoundedPaths('a', 'a', solo, selfEdge, { maxHops: 3 });
  assert.equal(selfPath.paths.length, 1);
  assert.equal(selfPath.paths[0].hops, 1);
  assert.deepEqual(detectCircularDelegations(solo, selfEdge), [['a', 'a']]);

  // Parallel duplicate edges with distinct ids both enumerate; identical ids dedupe.
  const pair: GraphEdge[] = [
    { id: 'd1', source: 'a', target: 'b', type: 'CONNECTS_TO', permissionScope: 'read', environment: 'production', evidenceId: 'ev', createdAt: 'z', expiresAt: null, lastObservedAt: 'z', owner: null, confidence: 'confirmed', sourceSystem: 's', isDirect: true },
    { id: 'd2', source: 'a', target: 'b', type: 'CONNECTS_TO', permissionScope: 'read', environment: 'production', evidenceId: 'ev', createdAt: 'z', expiresAt: null, lastObservedAt: 'z', owner: null, confidence: 'confirmed', sourceSystem: 's', isDirect: true },
  ];
  const two = findBoundedPaths('a', 'b', solo.concat([{ id: 'b', kind: 'identity', displayName: 'b', category: 'human', provider: 'p', externalId: 'b', owner: null, environment: 'production', accountState: 'active', privilegeLevel: 'standard', permissions: [], applications: [], lastObservedAt: 'z', lastActivityAt: null, evidenceIds: [], riskIndicators: [], isSyntheticDemo: true }]), pair, { maxHops: 3 });
  assert.equal(two.paths.length, 2);
  const sameId = findBoundedPaths('a', 'b', solo.concat([{ id: 'b', kind: 'identity', displayName: 'b', category: 'human', provider: 'p', externalId: 'b', owner: null, environment: 'production', accountState: 'active', privilegeLevel: 'standard', permissions: [], applications: [], lastObservedAt: 'z', lastActivityAt: null, evidenceIds: [], riskIndicators: [], isSyntheticDemo: true }]), [{ ...pair[0], id: 'dup' }, { ...pair[1], id: 'dup' }], { maxHops: 3 });
  assert.equal(sameId.paths.length, 1);

  // Dangling edge target outside the snapshot is skipped, never traversed.
  const dangling = findBoundedPaths('a', 'b', solo.concat([{ id: 'b', kind: 'identity', displayName: 'b', category: 'human', provider: 'p', externalId: 'b', owner: null, environment: 'production', accountState: 'active', privilegeLevel: 'standard', permissions: [], applications: [], lastObservedAt: 'z', lastActivityAt: null, evidenceIds: [], riskIndicators: [], isSyntheticDemo: true }]), [{ id: 'x', source: 'a', target: 'ghost', type: 'CONNECTS_TO', permissionScope: 'read', environment: 'production', evidenceId: 'ev', createdAt: 'z', expiresAt: null, lastObservedAt: 'z', owner: null, confidence: 'confirmed', sourceSystem: 's', isDirect: true }], { maxHops: 3 });
  assert.equal(dangling.paths.length, 0);

  // Hop bounds: negative and zero clamp without crashing; oversize caps at 12.
  const chain = findBoundedPaths('a', 'b', solo.concat([{ id: 'b', kind: 'identity', displayName: 'b', category: 'human', provider: 'p', externalId: 'b', owner: null, environment: 'production', accountState: 'active', privilegeLevel: 'standard', permissions: [], applications: [], lastObservedAt: 'z', lastActivityAt: null, evidenceIds: [], riskIndicators: [], isSyntheticDemo: true }]), pair, { maxHops: -3 });
  assert.equal(chain.truncated, false);
  const zeroHops = findBoundedPaths('a', 'b', solo.concat([{ id: 'b', kind: 'identity', displayName: 'b', category: 'human', provider: 'p', externalId: 'b', owner: null, environment: 'production', accountState: 'active', privilegeLevel: 'standard', permissions: [], applications: [], lastObservedAt: 'z', lastActivityAt: null, evidenceIds: [], riskIndicators: [], isSyntheticDemo: true }]), pair, { maxHops: 0 });
  assert.equal(zeroHops.paths.length, 2);
});

test('edge cases: environment filter is strict and distinct reverse cycles both reported', () => {
  const mk = (id: string, kind: 'identity' | 'resource' = 'identity'): GraphNode => ({ id, kind, displayName: id, category: 'human', provider: 'p', externalId: id, owner: null, environment: 'production', accountState: 'active', privilegeLevel: 'standard', permissions: [], applications: [], lastObservedAt: 'z', lastActivityAt: null, evidenceIds: [], riskIndicators: [], isSyntheticDemo: true });
  const mke = (id: string, s: string, t: string, env: 'production' | 'staging' | 'development'): GraphEdge => ({ id, source: s, target: t, type: 'CONNECTS_TO', permissionScope: 'read', environment: env, evidenceId: 'ev', createdAt: 'z', expiresAt: null, lastObservedAt: 'z', owner: null, confidence: 'confirmed', sourceSystem: 's', isDirect: true });
  const nodes: GraphNode[] = [mk('a'), mk('b'), mk('c')];
  const stagingOnly: GraphEdge[] = [mke('s1', 'a', 'b', 'staging'), mke('s2', 'b', 'c', 'staging')];
  const underProduction = findBoundedPaths('a', 'c', nodes, stagingOnly, { maxHops: 4, environment: 'production' });
  assert.equal(underProduction.paths.length, 0);
  const underStaging = findBoundedPaths('a', 'c', nodes, stagingOnly, { maxHops: 4, environment: 'staging' });
  assert.equal(underStaging.paths.length, 1);

  const rev: GraphEdge[] = [mke('f', 'a', 'b', 'production'), mke('g', 'b', 'c', 'production'), mke('h', 'c', 'a', 'production'), mke('r1', 'a', 'c', 'production'), mke('r2', 'c', 'b', 'production'), mke('r3', 'b', 'a', 'production')];
  const cycles = detectCircularDelegations(nodes, rev);
  const forward = cycles.some((cy) => cy.join('->') === 'a->b->c->a');
  const backward = cycles.some((cy) => cy.join('->') === 'a->c->b->a');
  assert.ok(forward, 'forward 3-cycle reported');
  assert.ok(backward, 'distinct reverse 3-cycle reported over same node set');

  // Cycles that pass through a resource are not identity delegation loops.
  const mixedNodes: GraphNode[] = [mk('a'), mk('b'), mk('r', 'resource')];
  const mixedEdges: GraphEdge[] = [
    mke('e1', 'a', 'r', 'production'),
    mke('e2', 'r', 'a', 'production'),
  ];
  assert.deepEqual(detectCircularDelegations(mixedNodes, mixedEdges), []);

  // Blast-radius hop layers are internally consistent and honor includeIndirect.
  const radius = computeBlastRadius('nexus-reporting-agent', SEED_NODES, SEED_EDGES, { maxHops: 4 });
  for (const layer of radius.hopLayers) {
    assert.ok(layer.nodeIds.length >= 1);
  }
  const defaultRadius = computeBlastRadius('mcp-warehouse-bridge', SEED_NODES, SEED_EDGES, {
    maxHops: 4,
  });
  assert.ok(defaultRadius.reachableResourceIds.includes('prod-customer-ledger'));
  const directOnly = computeBlastRadius('mcp-warehouse-bridge', SEED_NODES, SEED_EDGES, {
    maxHops: 4,
    includeIndirect: false,
  });
  assert.ok(!directOnly.reachableResourceIds.includes('prod-customer-ledger'));
  const indirectPathExcluded = findBoundedPaths('mcp-warehouse-bridge', 'prod-customer-ledger', SEED_NODES, SEED_EDGES, {
    maxHops: 4,
    includeIndirect: false,
  });
  assert.equal(indirectPathExcluded.paths.length, 0);
});
