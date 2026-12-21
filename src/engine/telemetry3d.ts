import {
  ExposureFinding,
  GraphEdge,
  GraphNode,
  IntegrationConnector,
} from './types';

export type TelemetryHealthStatus = 'nominal' | 'degraded' | 'critical' | 'isolated';

export interface SpatialServiceNode {
  id: string;
  label: string;
  roleLabel: string;
  cluster: 'ingress' | 'mesh' | 'core';
  status: TelemetryHealthStatus;
  position: [number, number, number];
  latencyMs: number;
  throughputRps: number;
  errorRatePct: number;
  coveragePct: number;
  connectedEdgeCount: number;
  sourceConnectorId?: string;
  graphNodeId?: string;
}

export interface SpatialServiceLink {
  id: string;
  sourceId: string;
  targetId: string;
  status: TelemetryHealthStatus;
  bandwidthScore: number;
  isMitigated: boolean;
}

export interface TelemetrySamplePoint {
  tickIndex: number;
  timestampLabel: string;
  throughputRps: number;
  p95LatencyMs: number;
  errorRatePct: number;
  trustEvaluationsPerSec: number;
}

export interface TelemetryFaultOverrides {
  injectedLatencyServiceIds?: string[];
}

export function classifyServiceStatus(params: {
  connectorStatus?: IntegrationConnector['status'];
  hasCriticalFinding: boolean;
  isIsolated: boolean;
  hasInjectedFault: boolean;
}): TelemetryHealthStatus {
  const p = params ?? {
    connectorStatus: undefined,
    hasCriticalFinding: false,
    isIsolated: false,
    hasInjectedFault: false,
  };
  // Active faults and critical findings always surface as critical, even when
  // the node is also isolated; isolation is reported only for healthy trauma.
  if (p.hasInjectedFault || p.hasCriticalFinding) return 'critical';
  if (p.isIsolated) return 'isolated';
  if (p.connectorStatus === 'disconnected') return 'critical';
  if (p.connectorStatus === 'degraded') return 'degraded';
  return 'nominal';
}

export function buildSpatialServiceTopology(params: {
  integrations: IntegrationConnector[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  findings: ExposureFinding[];
  mitigatedEdgeIds: string[];
  faultOverrides?: TelemetryFaultOverrides;
}): {
  services: SpatialServiceNode[];
  links: SpatialServiceLink[];
} {
  const {
    integrations = [],
    nodes = [],
    edges = [],
    findings = [],
    mitigatedEdgeIds = [],
    faultOverrides,
  } = params ?? {};
  const safeIntegrations = (integrations ?? []).filter(Boolean);
  const safeNodes = (nodes ?? []).filter(Boolean);
  const safeEdges = (edges ?? []).filter(Boolean);
  const safeFindings = (findings ?? []).filter(Boolean);
  const safeMitigated = mitigatedEdgeIds ?? [];
  const faultIds = faultOverrides?.injectedLatencyServiceIds ?? [];
  const hasInjectedFault = (id: string): boolean => faultIds.includes(id);

  const criticalNodeIds = new Set<string>();
  for (const f of safeFindings) {
    if (f.severity === 'critical') {
      criticalNodeIds.add(f.targetResourceId);
      for (const id of f.impactedIdentityIds) criticalNodeIds.add(id);
    }
  }

  const services: SpatialServiceNode[] = [];

  // Ring 1: Core crown assets & high-risk bridges (inner orbital hub)
  const coreTargets: Array<{
    graphId: string;
    fallbackLabel: string;
    role: string;
    pos: [number, number, number];
  }> = [
    {
      graphId: 'prod-customer-ledger',
      fallbackLabel: 'Prod Customer Ledger',
      role: 'Crown Database',
      pos: [0, 0.85, 0],
    },
    {
      graphId: 'nexus-reporting-agent',
      fallbackLabel: 'Nexus AI Agent',
      role: 'Autonomous AI Agent',
      pos: [-2.6, 0.4, 1.4],
    },
    {
      graphId: 'mcp-warehouse-bridge',
      fallbackLabel: 'MCP Warehouse Bridge',
      role: 'MCP Protocol Server',
      pos: [2.6, 0.35, 1.3],
    },
    {
      graphId: 'prod-iam-control-plane',
      fallbackLabel: 'AWS IAM Control Plane',
      role: 'Privileged Control Plane',
      pos: [0, 0.45, -2.7],
    },
    {
      graphId: 'svc-etl-legacy-sync',
      fallbackLabel: 'Legacy ETL Service Account',
      role: 'Unowned Service Account',
      pos: [1.25, -0.35, -1.5],
    },
  ];

  coreTargets.forEach((ct, idx) => {
    const gNode = safeNodes.find((n) => n.id === ct.graphId);
    const connectedEdges = safeEdges.filter(
      (e) => e.source === ct.graphId || e.target === ct.graphId,
    );
    const mitigatedCount = connectedEdges.filter((e) =>
      safeMitigated.includes(e.id),
    ).length;
    const activeCount = connectedEdges.length - mitigatedCount;
    const hasCriticalFinding =
      criticalNodeIds.has(ct.graphId) && mitigatedCount === 0;
    const hasFault = hasInjectedFault(ct.graphId);
    const isIsolated = connectedEdges.length > 0 && activeCount === 0;
    const isPartiallyMitigated = mitigatedCount > 0 && activeCount > 0;
    const status = classifyServiceStatus({
      connectorStatus: isPartiallyMitigated ? 'degraded' : 'connected',
      hasCriticalFinding,
      isIsolated,
      hasInjectedFault: hasFault,
    });

    const baseLatency = status === 'critical' ? 68 + idx * 9 : status === 'isolated' ? 14 : 21 + idx * 4;
    services.push({
      id: ct.graphId,
      label: gNode?.displayName ?? ct.fallbackLabel,
      roleLabel: ct.role,
      cluster: 'core',
      status,
      position: ct.pos,
      latencyMs: baseLatency + (hasFault ? 95 : 0),
      throughputRps: status === 'critical' ? 420 + idx * 45 : 680 + idx * 60,
      errorRatePct:
        status === 'critical' ? 3.8 : status === 'degraded' ? 1.4 : status === 'isolated' ? 0.02 : 0.12,
      coveragePct: 100,
      connectedEdgeCount: connectedEdges.length,
      graphNodeId: ct.graphId,
    });
  });

  // Ring 2: Outer telemetry connectors placed symmetrically around orbital perimeter
  const outerRadius = 5.4;
  safeIntegrations.forEach((conn, idx) => {
    const angle = (idx / Math.max(1, safeIntegrations.length)) * Math.PI * 2 + 0.32;
    const x = Math.cos(angle) * outerRadius;
    const z = Math.sin(angle) * outerRadius;
    const y = Math.sin(idx * 1.4) * 0.45 - 0.15;

    const hasFault = hasInjectedFault(conn.id);
    const status = classifyServiceStatus({
      connectorStatus: conn.status,
      hasCriticalFinding: false,
      isIsolated: false,
      hasInjectedFault: hasFault,
    });

    const latencyBase =
      status === 'critical' ? 132 : status === 'degraded' ? 84 : 18 + (idx % 4) * 5;
    services.push({
      id: conn.id,
      label: conn.name,
      roleLabel: conn.category,
      cluster: idx % 2 === 0 ? 'ingress' : 'mesh',
      status,
      position: [Number(x.toFixed(2)), Number(y.toFixed(2)), Number(z.toFixed(2))],
      latencyMs: latencyBase + (hasFault ? 88 : 0),
      throughputRps: Math.round(conn.recordsSynced * 0.42) + 120,
      errorRatePct:
        status === 'critical'
          ? 4.9
          : status === 'degraded'
            ? 2.15
            : 0.08,
      coveragePct: conn.coveragePct,
      connectedEdgeCount: Math.max(3, Math.round(conn.recordsSynced / 120)),
      sourceConnectorId: conn.id,
    });
  });

  // Build spatial links connecting core hub nodes from REAL graph edges so
  // every rendered link corresponds to an actual, mitigatable topology edge.
  const links: SpatialServiceLink[] = [];
  const coreIds = coreTargets.map((c) => c.graphId);
  const coreIdSet = new Set(coreIds);
  const coreLinks = safeEdges.filter(
    (e) => coreIdSet.has(e.source) && coreIdSet.has(e.target) && e.source !== e.target,
  );
  coreLinks.forEach((edge, idx) => {
    const srcSvc = services.find((s) => s.id === edge.source);
    const dstSvc = services.find((s) => s.id === edge.target);
    if (!srcSvc || !dstSvc) return;
    const isMitigated = safeMitigated.includes(edge.id);
    const linkStatus: TelemetryHealthStatus = isMitigated
      ? 'isolated'
      : srcSvc.status === 'critical' || dstSvc.status === 'critical'
        ? 'critical'
        : 'nominal';
    links.push({
      id: `core-link-${idx}`,
      sourceId: edge.source,
      targetId: edge.target,
      status: linkStatus,
      bandwidthScore: isMitigated ? 0.1 : 0.92,
      isMitigated,
    });
  });

  // Connector-to-core links
  safeIntegrations.forEach((conn, idx) => {
    const targetCore = coreIds[idx % coreIds.length];
    const svc = services.find((s) => s.id === conn.id);
    if (!svc) return;
    links.push({
      id: `conn-link-${conn.id}`,
      sourceId: conn.id,
      targetId: targetCore,
      status: svc.status,
      bandwidthScore: svc.status === 'degraded' ? 0.45 : 0.85,
      isMitigated: false,
    });
  });

  return { services, links };
}

export function generateInitialTelemetrySeries(
  services: SpatialServiceNode[],
  count = 20,
): TelemetrySamplePoint[] {
  const points: TelemetrySamplePoint[] = [];
  const boundedCount = Math.max(0, Math.min(240, Math.floor(Number(count) || 0)));
  for (let i = 0; i < boundedCount; i++) {
    points.push(computeNextTelemetrySample(services, i));
  }
  return points;
}

export function computeNextTelemetrySample(
  services: SpatialServiceNode[],
  tickIndex: number,
): TelemetrySamplePoint {
  const serviceList = (services ?? []).filter(Boolean);
  const safeTick = Number.isFinite(tickIndex) ? tickIndex : 0;
  const activeCount = Math.max(1, serviceList.length);
  const criticalCount = serviceList.filter((s) => s.status === 'critical').length;
  const degradedCount = serviceList.filter((s) => s.status === 'degraded').length;
  const isolatedCount = serviceList.filter((s) => s.status === 'isolated').length;

  const meanLatency =
    serviceList.reduce((acc, s) => acc + (Number(s.latencyMs) || 0), 0) / activeCount;
  const totalThroughput = serviceList.reduce(
    (acc, s) => acc + (Number(s.throughputRps) || 0),
    0,
  );

  // Deterministic wave harmonics simulating real telemetry variation without Math.random jitter
  const waveA = Math.sin(safeTick * 0.55) * 4.5;
  const waveB = Math.cos(safeTick * 0.35) * 2.8;

  const p95LatencyMs = Math.max(
    12,
    Math.round(meanLatency * 1.32 + criticalCount * 8 - isolatedCount * 5 + waveA),
  );
  const throughputRps = Math.max(
    450,
    Math.round(totalThroughput + waveB * 48 - degradedCount * 140 + isolatedCount * 95),
  );
  const errorRatePct = Number(
    Math.max(
      0.04,
      0.18 +
        criticalCount * 0.58 +
        degradedCount * 0.42 -
        isolatedCount * 0.14 +
        Math.abs(Math.sin(safeTick * 0.4)) * 0.22,
    ).toFixed(2),
  );
  const trustEvaluationsPerSec = Math.round(throughputRps * 1.48);

  const sec = (safeTick * 2) % 60;
  const min = Math.floor((safeTick * 2) / 60) % 60;
  const timestampLabel = `T+${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;

  return {
    tickIndex,
    timestampLabel,
    throughputRps,
    p95LatencyMs,
    errorRatePct,
    trustEvaluationsPerSec,
  };
}
