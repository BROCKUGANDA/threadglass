import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  Cpu,
  Gauge,
  Network,
  Pause,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  ShieldCheck,
  Sliders,
  Sparkles,
  Wrench,
  Zap,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import {
  buildSpatialServiceTopology,
  computeNextTelemetrySample,
  generateInitialTelemetrySeries,
  SpatialServiceNode,
  TelemetryHealthStatus,
  TelemetrySamplePoint,
} from '../engine/telemetry3d';
import { ServiceTopology3DCanvas } from '../components/ServiceTopology3DCanvas';
import { formatNumber } from '../components/ui';

type GraphMetricKey = 'throughputRps' | 'p95LatencyMs' | 'errorRatePct';

const METRIC_META: Record<
  GraphMetricKey,
  {
    label: string;
    unit: string;
    stroke: string;
    fillTop: string;
    fillBottom: string;
    accentText: string;
  }
> = {
  throughputRps: {
    label: 'Mesh Throughput',
    unit: 'RPS',
    stroke: '#22D3EE',
    fillTop: 'rgba(34, 211, 238, 0.28)',
    fillBottom: 'rgba(34, 211, 238, 0.01)',
    accentText: 'text-[#22D3EE]',
  },
  p95LatencyMs: {
    label: 'P95 Hop Latency',
    unit: 'ms',
    stroke: '#FBBF24',
    fillTop: 'rgba(251, 191, 36, 0.26)',
    fillBottom: 'rgba(251, 191, 36, 0.01)',
    accentText: 'text-[#FBBF24]',
  },
  errorRatePct: {
    label: 'Policy / Auth Anomaly',
    unit: '%',
    stroke: '#FB7185',
    fillTop: 'rgba(251, 113, 133, 0.28)',
    fillBottom: 'rgba(251, 113, 133, 0.01)',
    accentText: 'text-[#FB7185]',
  },
};

const STATUS_BADGE: Record<
  TelemetryHealthStatus,
  { label: string; text: string; border: string; bg: string }
> = {
  nominal: {
    label: 'NOMINAL',
    text: 'text-[#22D3EE]',
    border: 'border-[#22D3EE]/35',
    bg: 'bg-[#22D3EE]/10',
  },
  degraded: {
    label: 'DEGRADED',
    text: 'text-[#FBBF24]',
    border: 'border-[#FBBF24]/40',
    bg: 'bg-[#FBBF24]/10',
  },
  critical: {
    label: 'CRITICAL',
    text: 'text-[#FB7185]',
    border: 'border-[#FB7185]/45',
    bg: 'bg-[#FB7185]/12',
  },
  isolated: {
    label: 'ISOLATED',
    text: 'text-[#34D399]',
    border: 'border-[#34D399]/40',
    bg: 'bg-[#34D399]/10',
  },
};

export const Telemetry3DDashboardView: React.FC = () => {
  const {
    integrations,
    nodes,
    edges,
    findings,
    mitigatedEdgeIds,
    toggleMitigatedEdge,
    toggleConnectorSync,
    navigate,
    openAnalystWithPrompt,
  } = useWorkspace();

  const [injectedLatencyServiceIds, setInjectedLatencyServiceIds] = useState<string[]>([]);
  const [paused, setPaused] = useState(false);
  const [activeMetric, setActiveMetric] = useState<GraphMetricKey>('throughputRps');
  const [hoveredSampleIdx, setHoveredSampleIdx] = useState<number | null>(null);

  const topology = useMemo(
    () =>
      buildSpatialServiceTopology({
        integrations,
        nodes,
        edges,
        findings,
        mitigatedEdgeIds,
        faultOverrides: { injectedLatencyServiceIds },
      }),
    [integrations, nodes, edges, findings, mitigatedEdgeIds, injectedLatencyServiceIds],
  );

  const [selectedServiceId, setSelectedServiceId] = useState<string | null>(
    () => topology.services[0]?.id ?? null,
  );

  // Ensure selectedServiceId stays valid
  useEffect(() => {
    if (
      !selectedServiceId ||
      !topology.services.some((s) => s.id === selectedServiceId)
    ) {
      setSelectedServiceId(topology.services[0]?.id ?? null);
    }
  }, [selectedServiceId, topology.services]);

  const [series, setSeries] = useState<TelemetrySamplePoint[]>(() =>
    generateInitialTelemetrySeries(topology.services, 22),
  );

  // Append an immediate sample when topology health shifts (mitigation / fault injection / repair)
  useEffect(() => {
    setSeries((prev) => {
      const lastTick = prev[prev.length - 1]?.tickIndex ?? 21;
      const next = computeNextTelemetrySample(topology.services, lastTick + 1);
      return [...prev.slice(1), next];
    });
  }, [topology.services]);

  // Live streaming telemetry clock (~1.6s cadence for readable performance graphs)
  useEffect(() => {
    if (paused) return;
    const timer = window.setInterval(() => {
      setSeries((prev) => {
        const lastTick = prev[prev.length - 1]?.tickIndex ?? 21;
        const next = computeNextTelemetrySample(topology.services, lastTick + 1);
        return [...prev.slice(1), next];
      });
    }, 1600);
    return () => window.clearInterval(timer);
  }, [paused, topology.services]);

  const latestSample = series[series.length - 1];
  const selectedService: SpatialServiceNode | null =
    topology.services.find((s) => s.id === selectedServiceId) ??
    topology.services[0] ??
    null;

  const statusCounts = useMemo(() => {
    const counts = { nominal: 0, degraded: 0, critical: 0, isolated: 0 };
    for (const s of topology.services) {
      counts[s.status] += 1;
    }
    return counts;
  }, [topology.services]);

  const toggleFaultOnService = (serviceId: string) => {
    setInjectedLatencyServiceIds((prev) =>
      prev.includes(serviceId)
        ? prev.filter((id) => id !== serviceId)
        : [...prev, serviceId],
    );
  };

  // Compute SVG coordinates for the active streaming performance graph
  const chartGeom = useMemo(() => {
    const width = 760;
    const height = 220;
    const padX = 18;
    const padY = 18;
    const values = series.map((pt) => pt[activeMetric]);
    const rawMin = Math.min(...values);
    const rawMax = Math.max(...values);
    const span = Math.max(activeMetric === 'errorRatePct' ? 0.5 : 10, rawMax - rawMin);
    const yMin = Math.max(0, rawMin - span * 0.18);
    const yMax = rawMax + span * 0.18;
    const ySpan = Math.max(0.01, yMax - yMin);

    const coords = series.map((pt, idx) => {
      const x =
        padX + (idx / Math.max(1, series.length - 1)) * (width - padX * 2);
      const norm = (pt[activeMetric] - yMin) / ySpan;
      const y = height - padY - norm * (height - padY * 2);
      return { x: Number(x.toFixed(1)), y: Number(y.toFixed(1)), pt };
    });

    const linePath = coords
      .map((c, idx) => `${idx === 0 ? 'M' : 'L'} ${c.x} ${c.y}`)
      .join(' ');
    const areaPath =
      coords.length > 0
        ? `${linePath} L ${coords[coords.length - 1].x} ${height - padY} L ${coords[0].x} ${height - padY} Z`
        : '';

    return { width, height, padX, padY, coords, linePath, areaPath, yMin, yMax };
  }, [series, activeMetric]);

  const metricMeta = METRIC_META[activeMetric];
  const inspectedSample =
    hoveredSampleIdx !== null && series[hoveredSampleIdx]
      ? series[hoveredSampleIdx]
      : latestSample;

  // Derive the mitigation target from whichever core service is selected, so
  // imported/custom graphs and other core nodes remain controllable.
  const selectedMitigableEdge = useMemo(() => {
    if (!selectedService?.graphNodeId) return null;
    const graphId = selectedService.graphNodeId;
    const connected = edges.filter(
      (e) => e.source === graphId || e.target === graphId,
    );
    const bridgeTypes = new Set([
      'ASSUMES_ROLE',
      'DELEGATES_TO',
      'CONNECTS_TO',
      'WRITES',
      'ADMINISTERS',
      'TRUSTS',
    ]);
    return (
      connected.find((e) => !e.isLegitimateRequired && bridgeTypes.has(e.type)) ??
      connected.find((e) => !e.isLegitimateRequired) ??
      null
    );
  }, [selectedService, edges]);
  const isSelectedBridgeMitigable = Boolean(selectedMitigableEdge);
  const isBridgeMitigated = selectedMitigableEdge
    ? mitigatedEdgeIds.includes(selectedMitigableEdge.id)
    : false;

  return (
    <div className="space-y-6 min-w-0">
      {/* Top Telemetry Command Header */}
      <div className="rounded-2xl border border-[#22D3EE]/30 bg-gradient-to-br from-[#06090D] via-[#0B1218] to-[#0E1820] p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 shadow-[0_0_40px_rgba(34,211,238,0.06)]">
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono uppercase tracking-[0.14em] text-[#22D3EE]">
            <span>3D Spatial Telemetry Mesh</span>
            <span className="text-[#293638]">|</span>
            <span className="text-[#34D399] tabular-nums">
              {statusCounts.nominal + statusCounts.isolated}/{topology.services.length} Healthy
            </span>
            {statusCounts.critical > 0 && (
              <>
                <span className="text-[#293638]">|</span>
                <span className="text-[#FB7185] tabular-nums">
                  {statusCounts.critical} Critical Alert(s)
                </span>
              </>
            )}
          </div>
          <h2 className="text-xl sm:text-2xl font-display font-semibold text-[#E9E7DF] tracking-tight">
            Interactive Service Topology &amp; Live Performance Observatory
          </h2>
          <p className="text-xs text-[#A3B1AC] max-w-2xl">
            Inspect glowing multi-hop service nodes across the inner crown asset ring and outer SaaS/IdP telemetry perimeter. Inject faults, repair degraded connectors, or isolate attack bridges to watch real-time topology &amp; streaming performance graphs react.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => setPaused((p) => !p)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#293638] bg-[#0B1012] text-xs font-medium text-[#E9E7DF] hover:border-[#22D3EE] whitespace-nowrap"
          >
            {paused ? (
              <>
                <Play className="w-3.5 h-3.5 text-[#34D399]" /> Resume Stream
              </>
            ) : (
              <>
                <Pause className="w-3.5 h-3.5 text-[#FBBF24]" /> Pause Stream
              </>
            )}
          </button>

          {injectedLatencyServiceIds.length > 0 && (
            <button
              type="button"
              onClick={() => setInjectedLatencyServiceIds([])}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#293638] bg-[#0B1012] text-xs text-[#A3B1AC] hover:text-[#E9E7DF] whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" /> Clear Fault Injection
            </button>
          )}

          <button
            type="button"
            onClick={() => navigate('config-wizard')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg border border-[#22D3EE]/40 bg-[#22D3EE]/10 text-xs font-medium text-[#22D3EE] hover:bg-[#22D3EE]/20 whitespace-nowrap"
          >
            <Sliders className="w-3.5 h-3.5" /> Setup Wizard
          </button>
        </div>
      </div>

      {/* Live Numeric Telemetry Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3.5">
        <div className="rounded-xl border border-[#22D3EE]/25 bg-[#0A1116] p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.1em] text-[#86C7CF]">
            <span>Mesh Throughput</span>
            <Activity className="w-3.5 h-3.5 text-[#22D3EE]" />
          </div>
          <div className="text-2xl font-display font-semibold text-[#E9E7DF] tabular-nums">
            {latestSample?.throughputRps !== undefined ? formatNumber(latestSample.throughputRps) : ''}{' '}
            <span className="text-xs font-mono text-[#22D3EE]">RPS</span>
          </div>
          <div className="text-[11px] font-mono text-[#A3B1AC] tabular-nums">
            {latestSample?.trustEvaluationsPerSec !== undefined ? formatNumber(latestSample.trustEvaluationsPerSec) : ''} trust evals/s
          </div>
        </div>

        <div className="rounded-xl border border-[#FBBF24]/25 bg-[#0A1116] p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.1em] text-[#FBBF24]">
            <span>P95 Hop Latency</span>
            <Gauge className="w-3.5 h-3.5 text-[#FBBF24]" />
          </div>
          <div className="text-2xl font-display font-semibold text-[#E9E7DF] tabular-nums">
            {latestSample?.p95LatencyMs}{' '}
            <span className="text-xs font-mono text-[#FBBF24]">ms</span>
          </div>
          <div className="text-[11px] font-mono text-[#A3B1AC]">
            Across {topology.links.length} spatial conduits
          </div>
        </div>

        <div className="rounded-xl border border-[#FB7185]/25 bg-[#0A1116] p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.1em] text-[#FB7185]">
            <span>Anomaly / Error Rate</span>
            <ShieldAlert className="w-3.5 h-3.5 text-[#FB7185]" />
          </div>
          <div className="text-2xl font-display font-semibold text-[#E9E7DF] tabular-nums">
            {latestSample?.errorRatePct}%
          </div>
          <div className="text-[11px] font-mono text-[#A3B1AC] tabular-nums">
            {statusCounts.critical} critical · {statusCounts.degraded} degraded
          </div>
        </div>

        <div className="rounded-xl border border-[#34D399]/25 bg-[#0A1116] p-4 space-y-1">
          <div className="flex items-center justify-between text-[11px] font-mono uppercase tracking-[0.1em] text-[#34D399]">
            <span>Isolated / Hardened</span>
            <ShieldCheck className="w-3.5 h-3.5 text-[#34D399]" />
          </div>
          <div className="text-2xl font-display font-semibold text-[#E9E7DF] tabular-nums">
            {statusCounts.isolated + statusCounts.nominal}{' '}
            <span className="text-xs font-mono text-[#34D399]">
              / {topology.services.length}
            </span>
          </div>
          <div className="text-[11px] font-mono text-[#A3B1AC]">
            {mitigatedEdgeIds.length > 0
              ? `${mitigatedEdgeIds.length} active bridge isolation(s)`
              : 'Ready for counterfactual cut'}
          </div>
        </div>
      </div>

      {/* Primary Focal Element: Flagship Three.js 3D Topology Viewport */}
      <ServiceTopology3DCanvas
        services={topology.services}
        links={topology.links}
        selectedServiceId={selectedServiceId}
        onSelectService={(id) => setSelectedServiceId(id)}
        paused={paused}
        onTogglePause={() => setPaused((p) => !p)}
      />

      {/* Lower Split: Real-Time Performance Graph (7 cols) + Selected Service Inspector (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Real-Time Streaming Performance Graph */}
        <div className="min-w-0 lg:col-span-7 rounded-2xl border border-[#22D3EE]/25 bg-[#0A1116] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#22D3EE]">
                Real-Time Performance Stream · {paused ? 'PAUSED' : 'LIVE 1.6s CADENCE'}
              </div>
              <h3 className="text-base font-display font-semibold text-[#E9E7DF]">
                {metricMeta.label} Telemetry Window
              </h3>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0" role="tablist" aria-label="Telemetry graph metric">
              {(Object.keys(METRIC_META) as GraphMetricKey[]).map((key) => {
                const active = activeMetric === key;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveMetric(key)}
                    className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-[#18262E] text-[#22D3EE] border border-[#22D3EE]/50'
                        : 'bg-[#06090D] text-[#A3B1AC] border border-[#293638] hover:text-[#E9E7DF]'
                    }`}
                  >
                    {key === 'throughputRps'
                      ? 'Throughput'
                      : key === 'p95LatencyMs'
                        ? 'P95 Latency'
                        : 'Error Rate'}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Readout Strip for Inspected / Latest Sample */}
          {inspectedSample && (
            <div className="grid grid-cols-3 gap-3 rounded-xl border border-[#293638] bg-[#06090D] px-4 py-2.5 text-xs">
              <div>
                <div className="text-[10px] font-mono uppercase text-[#A3B1AC]">
                  Sample Window
                </div>
                <div className="font-mono font-semibold text-[#E9E7DF] tabular-nums">
                  {inspectedSample.timestampLabel}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-mono uppercase text-[#A3B1AC]">
                  Active Metric Value
                </div>
                <div className={`font-mono font-semibold tabular-nums ${metricMeta.accentText}`}>
                  {inspectedSample[activeMetric]} {metricMeta.unit}
                </div>
              </div>
              <div>
                <div className="text-[10px] font-mono uppercase text-[#A3B1AC]">
                  Trust Evaluations
                </div>
                <div className="font-mono font-semibold text-[#34D399] tabular-nums">
                  {inspectedSample.trustEvaluationsPerSec !== undefined ? formatNumber(inspectedSample.trustEvaluationsPerSec) : ''}/s
                </div>
              </div>
            </div>
          )}

          {/* Smooth SVG Area + Line Telemetry Chart */}
          <div className="relative rounded-xl border border-[#293638] bg-[#06090D] p-3">
            <svg
              viewBox={`0 0 ${chartGeom.width} ${chartGeom.height}`}
              className="w-full h-52 overflow-visible"
              role="img"
              aria-label={`${metricMeta.label} real-time line graph`}
            >
              <defs>
                <linearGradient id="tgTelemetryFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={metricMeta.fillTop} />
                  <stop offset="100%" stopColor={metricMeta.fillBottom} />
                </linearGradient>
              </defs>

              {/* Subtle horizontal calibration lines */}
              {[0.2, 0.45, 0.7, 0.92].map((ratio, idx) => {
                const y = chartGeom.padY + ratio * (chartGeom.height - chartGeom.padY * 2);
                return (
                  <line
                    key={idx}
                    x1={chartGeom.padX}
                    y1={y}
                    x2={chartGeom.width - chartGeom.padX}
                    y2={y}
                    stroke="rgba(134, 199, 207, 0.12)"
                    strokeDasharray="4 4"
                  />
                );
              })}

              {chartGeom.areaPath && (
                <path d={chartGeom.areaPath} fill="url(#tgTelemetryFill)" />
              )}

              {chartGeom.linePath && (
                <path
                  d={chartGeom.linePath}
                  fill="none"
                  stroke={metricMeta.stroke}
                  strokeWidth={2.5}
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              )}

              {/* Interactive sample points */}
              {chartGeom.coords.map((c, idx) => {
                const isLast = idx === chartGeom.coords.length - 1;
                const isHovered = hoveredSampleIdx === idx;
                return (
                  <g key={c.pt.tickIndex}>
                    {(isLast || isHovered) && (
                      <circle
                        cx={c.x}
                        cy={c.y}
                        r={isHovered ? 6 : 4.5}
                        fill="#06090D"
                        stroke={metricMeta.stroke}
                        strokeWidth={2.5}
                      />
                    )}
                    <rect
                      x={c.x - 14}
                      y={0}
                      width={28}
                      height={chartGeom.height}
                      fill="transparent"
                      className="cursor-crosshair"
                      onMouseEnter={() => setHoveredSampleIdx(idx)}
                      onMouseLeave={() => setHoveredSampleIdx(null)}
                    />
                  </g>
                );
              })}
            </svg>

            <div className="mt-1 flex items-center justify-between text-[10px] font-mono text-[#A3B1AC] tabular-nums px-1">
              <span>{series[0]?.timestampLabel}</span>
              <span>
                Range: {formatNumber(chartGeom.yMin, activeMetric === 'errorRatePct' ? 2 : 0)} –{' '}
                {formatNumber(chartGeom.yMax, activeMetric === 'errorRatePct' ? 2 : 0)} {metricMeta.unit}
              </span>
              <span>{series[series.length - 1]?.timestampLabel}</span>
            </div>
          </div>
        </div>

        {/* Selected Service Node Inspector & Live Fault / Remediation Controls */}
        <div className="min-w-0 lg:col-span-5 rounded-2xl border border-[#22D3EE]/25 bg-[#0A1116] p-5 space-y-4">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#22D3EE]">
                Focused Node Inspector
              </div>
              <h3 className="text-lg font-display font-semibold text-[#E9E7DF] truncate">
                {selectedService?.label ?? 'Select a service'}
              </h3>
              <div className="text-xs font-mono text-[#A3B1AC]">
                {selectedService?.roleLabel} · {selectedService?.cluster.toUpperCase()} RING
              </div>
            </div>
            {selectedService && (
              <span
                className={`px-2.5 py-1 rounded-md border text-[11px] font-mono font-semibold shrink-0 ${
                  STATUS_BADGE[selectedService.status].border
                } ${STATUS_BADGE[selectedService.status].bg} ${
                  STATUS_BADGE[selectedService.status].text
                }`}
              >
                {STATUS_BADGE[selectedService.status].label}
              </span>
            )}
          </div>

          {selectedService && (
            <>
              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="rounded-xl border border-[#293638] bg-[#06090D] p-3">
                  <div className="text-[10px] font-mono uppercase text-[#A3B1AC]">
                    Node Latency
                  </div>
                  <div className="text-lg font-display font-semibold text-[#E9E7DF] tabular-nums">
                    {selectedService.latencyMs} ms
                  </div>
                </div>
                <div className="rounded-xl border border-[#293638] bg-[#06090D] p-3">
                  <div className="text-[10px] font-mono uppercase text-[#A3B1AC]">
                    Node Throughput
                  </div>
                  <div className="text-lg font-display font-semibold text-[#22D3EE] tabular-nums">
                    {selectedService.throughputRps} RPS
                  </div>
                </div>
                <div className="rounded-xl border border-[#293638] bg-[#06090D] p-3">
                  <div className="text-[10px] font-mono uppercase text-[#A3B1AC]">
                    Anomaly Rate
                  </div>
                  <div className="text-lg font-display font-semibold text-[#FB7185] tabular-nums">
                    {selectedService.errorRatePct}%
                  </div>
                </div>
                <div className="rounded-xl border border-[#293638] bg-[#06090D] p-3">
                  <div className="text-[10px] font-mono uppercase text-[#A3B1AC]">
                    Telemetry Coverage
                  </div>
                  <div className="text-lg font-display font-semibold text-[#34D399] tabular-nums">
                    {selectedService.coveragePct}%
                  </div>
                </div>
              </div>

              {/* Interactive Node Actions updating 3D glow & real-time curves */}
              <div className="space-y-2 pt-1">
                <div className="text-[11px] font-mono uppercase tracking-[0.1em] text-[#A3B1AC]">
                  Interactive Live Controls
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => toggleFaultOnService(selectedService.id)}
                    className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                      injectedLatencyServiceIds.includes(selectedService.id)
                        ? 'bg-[#34D399] text-[#061014] font-semibold'
                        : 'border border-[#FB7185]/45 bg-[#FB7185]/12 text-[#FB7185] hover:bg-[#FB7185]/20'
                    }`}
                  >
                    <Zap className="w-3.5 h-3.5" />
                    {injectedLatencyServiceIds.includes(selectedService.id)
                      ? 'Clear Fault Injection'
                      : 'Inject Latency Spike'}
                  </button>

                  {selectedService.sourceConnectorId &&
                    selectedService.status === 'degraded' && (
                      <button
                        type="button"
                        onClick={() =>
                          toggleConnectorSync(selectedService.sourceConnectorId!)
                        }
                        className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-[#22D3EE] text-[#061014] text-xs font-semibold hover:bg-[#67e8f9] whitespace-nowrap"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        Repair Connector Auth
                      </button>
                    )}

                  {isSelectedBridgeMitigable && selectedMitigableEdge && (
                    <button
                      type="button"
                      title={`Toggle simulated mitigation on ${selectedMitigableEdge.id}`}
                      onClick={() => toggleMitigatedEdge(selectedMitigableEdge.id)}
                      className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                        isBridgeMitigated
                          ? 'border border-[#34D399]/50 bg-[#34D399]/15 text-[#34D399]'
                          : 'bg-[#E99A65] text-[#061014] hover:bg-[#e58a4d]'
                      }`}
                    >
                      <Wrench className="w-3.5 h-3.5" />
                      {isBridgeMitigated
                        ? `Restore ${selectedMitigableEdge.id}`
                        : `Simulate Cut ${selectedMitigableEdge.id}`}
                    </button>
                  )}

                  {selectedService.graphNodeId && (
                    <button
                      type="button"
                      onClick={() =>
                        navigate('thread-map', {
                          focusNodeId: selectedService.graphNodeId,
                        })
                      }
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#293638] bg-[#06090D] text-xs text-[#E9E7DF] hover:border-[#22D3EE] whitespace-nowrap"
                    >
                      <Network className="w-3.5 h-3.5 text-[#86C7CF]" />
                      Inspect in Thread Map
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() =>
                      openAnalystWithPrompt(
                        `Analyze telemetry health and blast radius for service "${selectedService.label}" (status: ${selectedService.status}, latency: ${selectedService.latencyMs}ms).`,
                        selectedService.graphNodeId,
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-[#293638] bg-[#06090D] text-xs text-[#E99A65] hover:border-[#E99A65] whitespace-nowrap"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    Ask AI Analyst
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Interactive Service Matrix (Mirrors 3D Nodes for Instant Selection & Per-Service Spark Bars) */}
      <div className="rounded-2xl border border-[#293638] bg-[#0A1116] p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#86C7CF]">
              Service Node Roster · Click Any Tile to Focus 3D Camera
            </div>
            <h3 className="text-base font-display font-semibold text-[#E9E7DF]">
              All Mapped Core Hubs &amp; Perimeter Connectors ({topology.services.length})
            </h3>
          </div>
          <div className="flex items-center gap-2 text-xs font-mono text-[#A3B1AC]">
            <Cpu className="w-3.5 h-3.5 text-[#22D3EE]" />
            <span>Synced with Graph &amp; Integration State</span>
          </div>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
          {topology.services.map((svc) => {
            const active = svc.id === selectedService?.id;
            const badge = STATUS_BADGE[svc.status];
            const latencyPct = Math.min(100, Math.round((svc.latencyMs / 200) * 100));
            return (
              <button
                key={svc.id}
                type="button"
                onClick={() => setSelectedServiceId(svc.id)}
                className={`text-left rounded-xl border p-3.5 transition-colors space-y-2.5 ${
                  active
                    ? 'border-[#22D3EE] bg-[#101E26] shadow-[0_0_24px_rgba(34,211,238,0.14)]'
                    : 'border-[#293638] bg-[#06090D] hover:border-[#86C7CF]/60'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span
                    className={`px-2 py-0.5 rounded border text-[10px] font-mono font-semibold ${badge.border} ${badge.bg} ${badge.text}`}
                  >
                    {badge.label}
                  </span>
                  <span className="text-[10px] font-mono uppercase text-[#A3B1AC]">
                    {svc.cluster}
                  </span>
                </div>

                <div>
                  <div className="text-xs font-semibold text-[#E9E7DF] truncate">
                    {svc.label}
                  </div>
                  <div className="text-[11px] font-mono text-[#A3B1AC] truncate">
                    {svc.roleLabel}
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span className="text-[#A3B1AC]">{svc.latencyMs}ms</span>
                    <span className="text-[#22D3EE]">{svc.throughputRps} rps</span>
                  </div>
                  <div className="h-1.5 rounded-full bg-[#11191B] overflow-hidden">
                    <div
                      className="h-full transition-all duration-300"
                      style={{
                        width: `${latencyPct}%`,
                        backgroundColor:
                          svc.status === 'critical'
                            ? '#FB7185'
                            : svc.status === 'degraded'
                              ? '#FBBF24'
                              : svc.status === 'isolated'
                                ? '#34D399'
                                : '#22D3EE',
                      }}
                    />
                  </div>
                </div>
              </button>
            );
          })}
        </div>

        {statusCounts.degraded > 0 && (
          <div className="rounded-xl border border-[#FBBF24]/40 bg-[#0B1012] px-4 py-3 flex items-center gap-3 text-xs">
            <AlertTriangle className="w-4 h-4 text-[#FBBF24] shrink-0" />
            <span className="text-[#A3B1AC]">
              Degraded perimeter connectors reduce real-time telemetry coverage. Click a{' '}
              <span className="text-[#FBBF24] font-semibold">DEGRADED</span> service tile above to repair its auth scope or inspect in Integrations.
            </span>
          </div>
        )}
      </div>
    </div>
  );
};
