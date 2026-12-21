import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSpatialServiceTopology,
  classifyServiceStatus,
  computeNextTelemetrySample,
  generateInitialTelemetrySeries,
} from './telemetry3d';
import { SEED_EDGES, SEED_INTEGRATIONS, SEED_NODES } from './seed';
import { deriveFindingsFromGraph } from './risk';

test('classifyServiceStatus distinguishes nominal, degraded, critical, and isolated', () => {
  assert.equal(
    classifyServiceStatus({
      connectorStatus: 'connected',
      hasCriticalFinding: false,
      isIsolated: false,
      hasInjectedFault: false,
    }),
    'nominal',
  );
  assert.equal(
    classifyServiceStatus({
      connectorStatus: 'degraded',
      hasCriticalFinding: false,
      isIsolated: false,
      hasInjectedFault: false,
    }),
    'degraded',
  );
  assert.equal(
    classifyServiceStatus({
      connectorStatus: 'connected',
      hasCriticalFinding: true,
      isIsolated: false,
      hasInjectedFault: false,
    }),
    'critical',
  );
  assert.equal(
    classifyServiceStatus({
      connectorStatus: 'connected',
      hasCriticalFinding: false,
      isIsolated: true,
      hasInjectedFault: false,
    }),
    'isolated',
  );
});

test('buildSpatialServiceTopology maps core nodes, connectors, and reacts to mitigations', () => {
  const baselineFindings = deriveFindingsFromGraph(SEED_NODES, SEED_EDGES);
  const baseline = buildSpatialServiceTopology({
    integrations: SEED_INTEGRATIONS,
    nodes: SEED_NODES,
    edges: SEED_EDGES,
    findings: baselineFindings,
    mitigatedEdgeIds: [],
  });

  assert.equal(baseline.services.length, 4 + SEED_INTEGRATIONS.length);
  const slack = baseline.services.find((s) => s.id === 'conn-slack-legacy');
  assert.equal(slack?.status, 'degraded');

  const mitigated = buildSpatialServiceTopology({
    integrations: SEED_INTEGRATIONS,
    nodes: SEED_NODES,
    edges: SEED_EDGES,
    findings: [],
    mitigatedEdgeIds: ['edge-flagship-3-bridge'],
  });
  const mcpBridge = mitigated.services.find((s) => s.id === 'mcp-warehouse-bridge');
  assert.equal(mcpBridge?.status, 'isolated');
  const coreLink = mitigated.links.find(
    (l) => l.sourceId === 'mcp-warehouse-bridge' && l.targetId === 'prod-customer-ledger',
  );
  assert.equal(coreLink?.isMitigated, true);
});

test('telemetry simulation generates bounded series and reflects fault recovery', () => {
  const findings = deriveFindingsFromGraph(SEED_NODES, SEED_EDGES);
  const baseline = buildSpatialServiceTopology({
    integrations: SEED_INTEGRATIONS,
    nodes: SEED_NODES,
    edges: SEED_EDGES,
    findings,
    mitigatedEdgeIds: [],
  });
  const series = generateInitialTelemetrySeries(baseline.services, 12);
  assert.equal(series.length, 12);

  const injected = buildSpatialServiceTopology({
    integrations: SEED_INTEGRATIONS,
    nodes: SEED_NODES,
    edges: SEED_EDGES,
    findings,
    mitigatedEdgeIds: [],
    faultOverrides: { injectedLatencyServiceIds: ['nexus-reporting-agent', 'conn-aws-iam'] },
  });

  const sampleNormal = computeNextTelemetrySample(baseline.services, 5);
  const sampleFault = computeNextTelemetrySample(injected.services, 5);
  assert.ok(sampleFault.p95LatencyMs > sampleNormal.p95LatencyMs);
  assert.ok(sampleFault.errorRatePct > sampleNormal.errorRatePct);
});
