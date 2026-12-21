import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ReactFlow,
  Background,
  Controls,
  MarkerType,
  type Node,
  type Edge,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  AlertTriangle,
  BookmarkPlus,
  Loader2,
  Pause,
  Play,
  RotateCcw,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { useWorkspace } from '../context/WorkspaceContext';
import { computeBlastRadius } from '../engine/graph';
import { friendlyErrorMessage, OutcomeLabel } from '../components/ui';
import { SimulationScenario } from '../engine/types';

const SCENARIO_LABELS: Record<SimulationScenario['scenarioType'], string> = {
  ai_agent_compromised: 'AI Agent Prompt / Tool Compromise',
  human_identity_compromised: 'Human Workstation Phishing',
  oauth_app_compromised: 'OAuth Application Token Leak',
  workload_credential_exposed: 'Workload Credential Exposure',
  service_account_compromised: 'Legacy Service Account Takeover',
  unapproved_agent_escalation: 'Unapproved Agent Escalation',
};

const MITIGATION_CANDIDATES = [
  {
    edgeId: 'edge-flagship-3-bridge',
    label: 'Sever MCP Warehouse Bridge → svc-etl-legacy-sync (ASSUMES_ROLE)',
    warning: null,
  },
  {
    edgeId: 'edge-flagship-4-ledger',
    label: 'Revoke expired svc-etl-legacy-sync → Prod Customer Ledger (WRITES)',
    warning: null,
  },
  {
    edgeId: 'edge-contractor-3-pat',
    label: 'Block MCP Repo Indexer → Legacy Build Bot PAT (DELEGATES_TO)',
    warning: null,
  },
  {
    edgeId: 'edge-shadow-3',
    label: 'Disconnect Shadow Support Agent → Legacy Slack Export (CONNECTS_TO)',
    warning: null,
  },
  {
    edgeId: 'edge-stale-1',
    label: 'Disable Departed SRE → Terraform Cloud API Token',
    warning: null,
  },
  {
    edgeId: 'edge-legit-2',
    label: 'Remove BI Read-Replica Proxy → Staging Analytics Mart',
    warning: 'Breaks legitimate analytics operations (PathSpec preservation alert)',
  },
];

export const CounterfactualLabView: React.FC = () => {
  const {
    nodes,
    edges,
    mitigatedEdgeIds,
    toggleMitigatedEdge,
    applyMitigationSet,
    resetMitigations,
    scenarios,
    saveScenario,
    selectedNodeId,
    latestResults,
    navigate,
    showToast,
  } = useWorkspace();

  const identities = useMemo(
    () => nodes.filter((n) => n.kind === 'identity'),
    [nodes],
  );

  const [compromisedId, setCompromisedId] = useState<string>(
    selectedNodeId && identities.some((i) => i.id === selectedNodeId)
      ? selectedNodeId
      : 'nexus-reporting-agent',
  );
  const [scenarioType, setScenarioType] =
    useState<SimulationScenario['scenarioType']>('ai_agent_compromised');
  const [maxHops, setMaxHops] = useState<number>(5);
  const [currentHop, setCurrentHop] = useState<number>(5);
  const [playing, setPlaying] = useState<boolean>(false);
  const [scenarioNameInput, setScenarioNameInput] = useState<string>('');
  const [saving, setSaving] = useState(false);
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  useEffect(() => {
    if (selectedNodeId && identities.some((i) => i.id === selectedNodeId)) {
      setCompromisedId(selectedNodeId);
    }
  }, [selectedNodeId, identities]);

  const baselineRadius = useMemo(
    () => computeBlastRadius(compromisedId, nodes, edges, { maxHops }),
    [compromisedId, nodes, edges, maxHops],
  );

  const mitigatedRadius = useMemo(
    () =>
      computeBlastRadius(compromisedId, nodes, edges, {
        maxHops,
        mitigatedEdgeIds,
      }),
    [compromisedId, nodes, edges, maxHops, mitigatedEdgeIds],
  );

  const effectiveMaxLayer = Math.max(
    1,
    mitigatedRadius.hopLayers[mitigatedRadius.hopLayers.length - 1]?.hop ?? 1,
  );

  useEffect(() => {
    setCurrentHop((h) => Math.min(Math.max(h, 0), effectiveMaxLayer));
  }, [effectiveMaxLayer]);

  useEffect(() => {
    if (!playing) return;
    const timer = setInterval(() => {
      setCurrentHop((prev) => (prev >= effectiveMaxLayer ? prev : prev + 1));
    }, 950);
    return () => clearInterval(timer);
  }, [playing, effectiveMaxLayer]);

  useEffect(() => {
    if (playing && currentHop >= effectiveMaxLayer) {
      setPlaying(false);
    }
  }, [playing, currentHop, effectiveMaxLayer]);

  const visibleNodeDepths = useMemo(() => {
    const map = new Map<string, number>([[compromisedId, 0]]);
    for (const layer of mitigatedRadius.hopLayers) {
      if (layer.hop <= currentHop) {
        for (const nid of layer.nodeIds) {
          if (!map.has(nid)) map.set(nid, layer.hop);
        }
      }
    }
    return map;
  }, [compromisedId, mitigatedRadius.hopLayers, currentHop]);

  const flowNodes: Node[] = useMemo(() => {
    const byHop = new Map<number, string[]>();
    for (const [id, hop] of visibleNodeDepths.entries()) {
      const arr = byHop.get(hop) ?? [];
      arr.push(id);
      byHop.set(hop, arr);
    }

    const result: Node[] = [];
    for (const [hop, ids] of byHop.entries()) {
      ids.forEach((id, idx) => {
        const gNode = nodes.find((n) => n.id === id);
        if (!gNode) return;
        const isStart = hop === 0;
        const isCritical =
          gNode.kind === 'resource' &&
          (gNode.sensitivity === 'critical' || gNode.sensitivity === 'high');
        const isNewlyReached = hop === currentHop && hop > 0;

        const borderColor = isStart
          ? '#E99A65'
          : isCritical
            ? '#F07167'
            : isNewlyReached
              ? '#E8BF73'
              : '#86C7CF';

        result.push({
          id,
          position: { x: 40 + hop * 270, y: 40 + idx * 100 },
          data: {
            label: (
              <div className="text-left">
                <div
                  className="text-[10px] font-mono uppercase"
                  style={{ color: borderColor }}
                >
                  {isStart ? 'Compromise Origin' : `Hop ${hop} · ${gNode.category}`}
                </div>
                <div className="text-xs font-semibold text-[#E9E7DF] truncate">
                  {gNode.displayName}
                </div>
              </div>
            ),
          },
          style: {
            width: 215,
            background: '#11191B',
            color: '#E9E7DF',
            border: `1.5px solid ${borderColor}`,
            borderRadius: 8,
            padding: '8px 10px',
          },
        });
      });
    }
    return result;
  }, [visibleNodeDepths, nodes, currentHop]);

  const flowEdges: Edge[] = useMemo(() => {
    const visibleIds = new Set(visibleNodeDepths.keys());
    const activeEdgeIds = new Set<string>();
    for (const layer of mitigatedRadius.hopLayers) {
      if (layer.hop <= currentHop) {
        layer.edgeIds.forEach((eid) => activeEdgeIds.add(eid));
      }
    }

    return edges
      .filter(
        (e) =>
          activeEdgeIds.has(e.id) &&
          visibleIds.has(e.source) &&
          visibleIds.has(e.target) &&
          !mitigatedEdgeIds.includes(e.id),
      )
      .map((e) => {
        const targetNode = nodes.find((n) => n.id === e.target);
        const criticalTarget = targetNode?.sensitivity === 'critical';
        const color = criticalTarget ? '#F07167' : '#E99A65';
        return {
          id: e.id,
          source: e.source,
          target: e.target,
          label: e.type,
          animated: true,
          markerEnd: { type: MarkerType.ArrowClosed, color },
          style: { stroke: color, strokeWidth: 1.8 },
          labelStyle: {
            fill: '#E9E7DF',
            fontSize: 10,
            fontFamily: 'IBM Plex Mono, monospace',
          },
          labelBgStyle: { fill: '#0B1012' },
        };
      });
  }, [visibleNodeDepths, mitigatedRadius.hopLayers, currentHop, edges, mitigatedEdgeIds, nodes]);

  const handleSaveScenario = async (e: React.FormEvent) => {
    e.preventDefault();
    if (saving) return;
    const startNode = nodes.find((n) => n.id === compromisedId);
    setSaving(true);
    try {
      await saveScenario({
        name:
          scenarioNameInput.trim() ||
          `Sim: ${startNode?.displayName ?? compromisedId} (${mitigatedEdgeIds.length} fixes)`,
        compromisedId,
        scenarioType,
        maxHops,
        mitigatedEdgeIds: [...mitigatedEdgeIds],
      });
      setScenarioNameInput('');
    } catch (err) {
      showToast('error', friendlyErrorMessage(err, 'Counterfactual scenario could not be saved.'));
    } finally {
      if (mountedRef.current) setSaving(false);
    }
  };

  const criticalSaved =
    baselineRadius.criticalResourceIds.length -
    mitigatedRadius.criticalResourceIds.length;

  return (
    <div className="space-y-4">
      {/* Top Scenario & Baseline vs Mitigated Summary */}
      <div className="grid lg:grid-cols-4 gap-4">
        <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4">
          <div className="text-xs text-[#A3B1AC]">Baseline Reachable Resources</div>
          <div className="mt-1 text-2xl font-display font-semibold tabular-nums text-[#E9E7DF]">
            {baselineRadius.reachableResourceIds.length}
          </div>
          <div className="text-xs text-[#A3B1AC] mt-1">
            {baselineRadius.reachableIdentityIds.length} lateral identities
          </div>
        </div>
        <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4">
          <div className="text-xs text-[#A3B1AC]">Baseline Critical Assets</div>
          <div className="mt-1 text-2xl font-display font-semibold tabular-nums text-[#F07167]">
            {baselineRadius.criticalResourceIds.length}
          </div>
          <div className="text-xs text-[#A3B1AC] mt-1">
            {baselineRadius.paths.length} multi-hop paths
          </div>
        </div>
        <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4">
          <div className="text-xs text-[#A3B1AC]">Mitigated Critical Assets</div>
          <div className="mt-1 text-2xl font-display font-semibold tabular-nums text-[#BCE4D3]">
            {mitigatedRadius.criticalResourceIds.length}
          </div>
          <div className="text-xs text-[#A3B1AC] mt-1">
            {criticalSaved > 0
              ? `-${criticalSaved} critical asset(s) isolated`
              : `${mitigatedEdgeIds.length} edge mitigation(s) active`}
          </div>
        </div>
        <div className="rounded-xl border border-[#293638] bg-[#11191B] p-4">
          <div className="text-xs text-[#A3B1AC]">Live PathSpec Guardrails</div>
          <div className="mt-2 space-y-1.5 text-xs">
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono truncate text-[#E9E7DF]">
                Prod Ledger Isolation
              </span>
              <OutcomeLabel
                outcome={
                  latestResults['deny-reporting-agent-prod-ledger']?.outcome ??
                  'PENDING'
                }
              />
            </div>
            <div className="flex items-center justify-between gap-2">
              <span className="font-mono truncate text-[#E9E7DF]">
                Staging Mart Preserved
              </span>
              <OutcomeLabel
                outcome={
                  latestResults['allow-reporting-agent-staging-mart']?.outcome ??
                  'PENDING'
                }
              />
            </div>
          </div>
        </div>
      </div>

      {/* Main 3-Pane Lab */}
      <div className="grid xl:grid-cols-12 gap-4">
        {/* Left: Compromise Selector & Saved Scenarios */}
        <div className="xl:col-span-3 rounded-xl border border-[#293638] bg-[#11191B] p-4 space-y-4">
          <div className="space-y-3">
            <h2 className="text-sm font-display font-semibold text-[#E9E7DF]">
              Scenario Parameters
            </h2>
            <label className="block space-y-1 text-xs">
              <span className="text-[#A3B1AC]">Compromised Identity</span>
              <select
                value={compromisedId}
                onChange={(e) => {
                  setCompromisedId(e.target.value);
                  setCurrentHop(5);
                }}
                className="w-full px-2.5 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
              >
                {identities.map((id) => (
                  <option key={id.id} value={id.id}>
                    {id.displayName} ({id.category})
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1 text-xs">
              <span className="text-[#A3B1AC]">Scenario Type</span>
              <select
                value={scenarioType}
                onChange={(e) =>
                  setScenarioType(
                    e.target.value as SimulationScenario['scenarioType'],
                  )
                }
                className="w-full px-2.5 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
              >
                {Object.entries(SCENARIO_LABELS).map(([k, v]) => (
                  <option key={k} value={k}>
                    {v}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1 text-xs">
              <div className="flex justify-between">
                <span className="text-[#A3B1AC]">Max Traversal Hops</span>
                <span className="font-mono text-[#E99A65]">{maxHops}</span>
              </div>
              <input
                type="range"
                min={1}
                max={7}
                value={maxHops}
                onChange={(e) => setMaxHops(Number(e.target.value))}
                className="w-full accent-[#E99A65]"
              />
            </label>
          </div>

          <form
            onSubmit={handleSaveScenario}
            className="space-y-2 pt-3 border-t border-[#293638]"
          >
            <input
              type="text"
              value={scenarioNameInput}
              onChange={(e) => setScenarioNameInput(e.target.value)}
              placeholder="Name counterfactual snapshot..."
              className="w-full px-2.5 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
            />
            <button
              type="submit"
              disabled={saving}
              className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] disabled:opacity-40"
            >
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  Saving Scenario…
                </>
              ) : (
                <>
                  <BookmarkPlus className="w-3.5 h-3.5" />
                  Save Snapshot Scenario
                </>
              )}
            </button>
          </form>

          <div className="space-y-2 pt-3 border-t border-[#293638]">
            <div className="text-xs font-medium text-[#A3B1AC]">
              Saved Scenarios ({scenarios.length})
            </div>
            <div className="space-y-1.5 max-h-48 overflow-y-auto">
              {scenarios.map((sc) => (
                <button
                  key={sc.id}
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setCompromisedId(sc.compromisedId);
                    setScenarioType(sc.scenarioType);
                    setMaxHops(sc.maxHops);
                    setCurrentHop(sc.maxHops);
                    applyMitigationSet(sc.mitigatedEdgeIds ?? []);
                  }}
                  className="w-full text-left rounded border border-[#293638] bg-[#0B1012] p-2 hover:border-[#86C7CF]/60 transition-colors"
                >
                  <div className="text-xs font-medium text-[#E9E7DF] truncate">
                    {sc.name}
                  </div>
                  <div className="text-[10px] font-mono text-[#A3B1AC]">
                    {sc.compromisedId} · {sc.maxHops} hops
                  </div>
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Center: Blast-Radius Graph + Bottom Timeline Scrubber */}
        <div className="xl:col-span-6 rounded-xl border border-[#293638] bg-[#0B1012] flex flex-col overflow-hidden">
          <div className="h-[460px] w-full" data-testid="counterfactual-canvas">
            <ReactFlow nodes={flowNodes} edges={flowEdges} fitView>
              <Background color="#293638" gap={24} />
              <Controls className="!bg-[#11191B] !border-[#293638] !text-[#E9E7DF]" />
            </ReactFlow>
          </div>

          {/* Playback Timeline Bar */}
          <div className="border-t border-[#293638] bg-[#11191B] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setCurrentHop((h) => Math.max(0, h - 1));
                  }}
                  aria-label="Step back one hop"
                  className="p-2 rounded border border-[#293638] bg-[#0B1012] text-[#E9E7DF] hover:border-[#E99A65]"
                >
                  <SkipBack className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!playing && currentHop >= effectiveMaxLayer) {
                      setCurrentHop(0);
                    }
                    setPlaying((p) => !p);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded bg-[#E99A65] text-[#0B1012] text-xs font-semibold"
                >
                  {playing ? (
                    <>
                      <Pause className="w-3.5 h-3.5" />
                      Pause
                    </>
                  ) : (
                    <>
                      <Play className="w-3.5 h-3.5" />
                      Play Propagation
                    </>
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setPlaying(false);
                    setCurrentHop((h) => Math.min(effectiveMaxLayer, h + 1));
                  }}
                  aria-label="Step forward one hop"
                  className="p-2 rounded border border-[#293638] bg-[#0B1012] text-[#E9E7DF] hover:border-[#E99A65]"
                >
                  <SkipForward className="w-3.5 h-3.5" />
                </button>
              </div>

              <div className="text-xs font-mono text-[#E9E7DF]">
                Propagation Step: <span className="text-[#E99A65]">Hop {currentHop}</span> /{' '}
                {effectiveMaxLayer} · {visibleNodeDepths.size} nodes exposed
              </div>
            </div>

            <input
              type="range"
              min={0}
              max={effectiveMaxLayer}
              value={currentHop}
              onChange={(e) => {
                setPlaying(false);
                setCurrentHop(Number(e.target.value));
              }}
              aria-label="Playback hop scrubber"
              className="w-full accent-[#E99A65]"
            />
          </div>
        </div>

        {/* Right: Counterfactual Fix Toggles & Reachable Assets */}
        <div className="xl:col-span-3 rounded-xl border border-[#293638] bg-[#11191B] p-4 space-y-4">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-display font-semibold text-[#E9E7DF]">
              Counterfactual Mitigations
            </h2>
            {mitigatedEdgeIds.length > 0 && (
              <button
                type="button"
                onClick={resetMitigations}
                className="inline-flex items-center gap-1 text-[11px] text-[#86C7CF] hover:underline"
              >
                <RotateCcw className="w-3 h-3" />
                Reset
              </button>
            )}
          </div>

          <div className="space-y-2">
            {MITIGATION_CANDIDATES.map((cand) => {
              const checked = mitigatedEdgeIds.includes(cand.edgeId);
              return (
                <label
                  key={cand.edgeId}
                  className={`block rounded-lg border p-2.5 cursor-pointer transition-colors ${
                    checked
                      ? 'border-[#E99A65]/70 bg-[#182326]'
                      : 'border-[#293638] bg-[#0B1012]'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => toggleMitigatedEdge(cand.edgeId)}
                      className="mt-0.5 accent-[#E99A65]"
                    />
                    <div className="space-y-1">
                      <div className="text-xs text-[#E9E7DF] leading-snug">
                        {cand.label}
                      </div>
                      {cand.warning && (
                        <div className="text-[11px] text-[#E8BF73] flex items-center gap-1">
                          <AlertTriangle className="w-3 h-3 shrink-0" />
                          <span>{cand.warning}</span>
                        </div>
                      )}
                    </div>
                  </div>
                </label>
              );
            })}
          </div>

          <div className="pt-3 border-t border-[#293638] space-y-2">
            <div className="text-xs font-medium text-[#A3B1AC]">
              Reachable Target Resources ({mitigatedRadius.reachableResourceIds.length})
            </div>
            <div className="space-y-1 max-h-36 overflow-y-auto text-xs">
              {mitigatedRadius.reachableResourceIds.length === 0 ? (
                <div className="text-[#BCE4D3] font-mono">
                  0 resources reachable under current controls.
                </div>
              ) : (
                mitigatedRadius.reachableResourceIds.map((rid) => {
                  const res = nodes.find((n) => n.id === rid);
                  return (
                    <div
                      key={rid}
                      className="flex items-center justify-between py-1 border-b border-[#293638]/50"
                    >
                      <span className="text-[#E9E7DF] truncate">
                        {res?.displayName ?? rid}
                      </span>
                      <span
                        className={`font-mono text-[10px] ${
                          res?.sensitivity === 'critical'
                            ? 'text-[#F07167]'
                            : 'text-[#A3B1AC]'
                        }`}
                      >
                        {res?.sensitivity}
                      </span>
                    </div>
                  );
                })
              )}
            </div>
            <button
              type="button"
              onClick={() => navigate('remediation')}
              className="w-full mt-2 px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs font-medium text-[#86C7CF] hover:border-[#86C7CF]/60"
            >
              Promote Fix to Remediation Studio
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
