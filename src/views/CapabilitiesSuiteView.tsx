import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  Bookmark,
  Camera,
  Check,
  CheckCircle2,
  Code2,
  Compass,
  Copy,
  Download,
  FileCheck2,
  GitCompare,
  Layers,
  Network,
  Play,
  Plus,
  Search,
  Send,
  ShieldAlert,
  ShieldCheck,
  Trash2,
  UserPlus,
} from 'lucide-react';
import { CapabilitiesTabId, useWorkspace } from '../context/WorkspaceContext';
import {
  AlertRuleMetric,
  buildSignedWebhookPayload,
  ComplianceFrameworkId,
  diffWorkspaceSnapshots,
  evaluateComplianceFrameworks,
  executeThreatHuntQuery,
  generatePolicyArtifact,
  PLATFORM_CAPABILITY_CATALOG,
  PlatformCapabilityEntry,
  PolicyArtifactFormat,
  PRESET_THREAT_HUNTS,
  runHygieneScannerSuite,
  ThreatHuntFilter,
} from '../engine/capabilities';
import { Severity } from '../engine/types';
import { rowsToCsvWithBom } from '../engine/export';
import { SeverityLabel } from '../components/ui';

const TAB_ITEMS: Array<{
  id: CapabilitiesTabId;
  label: string;
  Icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'directory', label: 'Capabilities & Scanners', Icon: Layers },
  { id: 'hunts', label: 'Threat Hunts & Ownership', Icon: Search },
  { id: 'compliance', label: 'Compliance Frameworks', Icon: FileCheck2 },
  { id: 'iac', label: 'Policy-as-Code Exports', Icon: Code2 },
  { id: 'alerts', label: 'Alerts, Watchlist & SOAR', Icon: Bell },
  { id: 'snapshots', label: 'Time-Machine Diffs', Icon: GitCompare },
];

export const CapabilitiesSuiteView: React.FC = () => {
  const {
    activeTenant,
    nodes,
    edges,
    findings,
    rules,
    latestResults,
    integrations,
    remediations,
    evidence,
    mitigatedEdgeIds,
    activeCapabilitiesTab,
    setActiveCapabilitiesTab,
    watchlistedNodeIds,
    toggleWatchlistNode,
    assignNodeOwner,
    alertRules,
    alertNotifications,
    createAlertRule,
    toggleAlertRule,
    deleteAlertRule,
    acknowledgeAlert,
    resolveAlert,
    snapshots,
    captureSnapshot,
    deleteSnapshot,
    navigate,
    showToast,
    hasPermission,
  } = useWorkspace();
  const canExport = hasPermission('export_reports');

  // Tab 1 state: Directory & Hygiene Scanners
  const [capSearch, setCapSearch] = useState('');
  const [capPillar, setCapPillar] = useState<string>('All');
  const [selectedScannerId, setSelectedScannerId] = useState<string | null>(null);

  // Tab 2 state: Threat Hunts & Bulk Ownership
  const [huntFilter, setHuntFilter] = useState<ThreatHuntFilter>(
    PRESET_THREAT_HUNTS[0].filter,
  );
  const [activePresetHuntId, setActivePresetHuntId] = useState<string>(
    PRESET_THREAT_HUNTS[0].id,
  );
  const [selectedHuntNodeIds, setSelectedHuntNodeIds] = useState<string[]>([]);
  const [bulkOwnerInput, setBulkOwnerInput] = useState('');

  // Tab 3 state: Compliance Frameworks
  const [activeFrameworkId, setActiveFrameworkId] =
    useState<ComplianceFrameworkId>('soc2');

  // Tab 4 state: IaC & Policy Exports
  const [policyFormat, setPolicyFormat] =
    useState<PolicyArtifactFormat>('terraform_iam');
  const [copiedPolicy, setCopiedPolicy] = useState(false);
  const mountedRef = useRef(true);
  useEffect(
    () => () => {
      mountedRef.current = false;
    },
    [],
  );

  // Tab 5 state: Alert Rules & Webhook Tester
  const [ruleName, setRuleName] = useState('');
  const [ruleMetric, setRuleMetric] =
    useState<AlertRuleMetric>('unowned_identities');
  const [ruleThreshold, setRuleThreshold] = useState(3);
  const [ruleSeverity, setRuleSeverity] = useState<Severity>('high');
  const [ruleChannel, setRuleChannel] = useState<'slack' | 'pagerduty' | 'webhook'>(
    'slack',
  );
  const [webhookUrl, setWebhookUrl] = useState(
    'https://hooks.slack.com/services/T04NORTH/B08GUARD/verify',
  );
  const [webhookSecret, setWebhookSecret] = useState('replace-me-with-shared-secret');
  const [webhookEventType, setWebhookEventType] = useState(
    'posture.exposure.alert',
  );
  const [webhookTestOutput, setWebhookTestOutput] = useState<{
    signatureHeader: string;
    payloadJson: string;
    validUrl: boolean;
  } | null>(null);

  // Tab 6 state: Snapshot Diffs
  const [snapshotLabel, setSnapshotLabel] = useState('');
  const [compareBaselineId, setCompareBaselineId] = useState<string>(
    () => snapshots[snapshots.length - 1]?.id ?? snapshots[0]?.id ?? '',
  );
  const [compareTargetId, setCompareTargetId] = useState<string>(
    () => snapshots[0]?.id ?? '',
  );

  // Live computed data
  const hygieneScanners = useMemo(
    () =>
      runHygieneScannerSuite({
        nodes,
        edges,
        findings,
        integrations,
        mitigatedEdgeIds,
      }),
    [nodes, edges, findings, integrations, mitigatedEdgeIds],
  );

  const filteredCapabilities = useMemo(() => {
    const q = capSearch.trim().toLowerCase();
    return PLATFORM_CAPABILITY_CATALOG.filter((c) => {
      if (capPillar !== 'All' && c.pillar !== capPillar) return false;
      if (
        q &&
        !c.name.toLowerCase().includes(q) &&
        !c.description.toLowerCase().includes(q) &&
        !c.pillar.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [capSearch, capPillar]);

  const huntMatches = useMemo(
    () => executeThreatHuntQuery(nodes, edges, huntFilter),
    [nodes, edges, huntFilter],
  );

  const complianceAssessments = useMemo(
    () =>
      evaluateComplianceFrameworks({
        nodes,
        findings,
        rules,
        latestResults,
        integrations,
        remediations,
        evidence,
        mitigatedEdgeIds,
      }),
    [
      nodes,
      findings,
      rules,
      latestResults,
      integrations,
      remediations,
      evidence,
      mitigatedEdgeIds,
    ],
  );

  const activeFramework =
    complianceAssessments.find((f) => f.id === activeFrameworkId) ??
    complianceAssessments[0];

  const policyArtifact = useMemo(
    () =>
      generatePolicyArtifact({
        format: policyFormat,
        tenant: activeTenant,
        findings,
        rules,
        mitigatedEdgeIds,
      }),
    [policyFormat, activeTenant, findings, rules, mitigatedEdgeIds],
  );

  const effectiveBaseline =
    snapshots.find((s) => s.id === compareBaselineId) ??
    snapshots[snapshots.length - 1] ??
    snapshots[0];
  const effectiveTarget =
    snapshots.find((s) => s.id === compareTargetId) ?? snapshots[0];

  const snapshotDiff = useMemo(() => {
    if (!effectiveBaseline || !effectiveTarget) return null;
    return diffWorkspaceSnapshots(effectiveBaseline, effectiveTarget);
  }, [effectiveBaseline, effectiveTarget]);

  const launchCapability = (cap: PlatformCapabilityEntry) => {
    if (cap.targetPage === 'capabilities' && cap.targetTab) {
      setActiveCapabilitiesTab(cap.targetTab);
      return;
    }
    navigate(cap.targetPage, { capTab: cap.targetTab });
  };

  const handleBulkOwnerApply = (e: React.FormEvent) => {
    e.preventDefault();
    const res = assignNodeOwner(selectedHuntNodeIds, bulkOwnerInput);
    if (res.ok) {
      setSelectedHuntNodeIds([]);
      setBulkOwnerInput('');
    } else {
      showToast('error', res.message || 'Owner assignment could not complete.');
    }
  };

  const exportHuntCsv = () => {
    if (!canExport) {
      showToast('error', 'Active role lacks report export permission.');
      return;
    }
    const rows: Array<Array<unknown>> = [
      ['id', 'displayName', 'kind', 'category', 'environment', 'owner', 'riskScore', 'severity'],
      ...huntMatches.map((m) => [
        m.node.id,
        m.node.displayName,
        m.node.kind,
        m.node.category,
        m.node.environment,
        m.node.owner ?? 'Unowned',
        m.riskScore,
        m.severity,
      ]),
    ];
    const blob = new Blob([rowsToCsvWithBom(rows)], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `threadglass-threat-hunt-${activeTenant.slug}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadComplianceBundle = () => {
    if (!canExport) {
      showToast('error', 'Active role lacks report export permission.');
      return;
    }
    const blob = new Blob([JSON.stringify(complianceAssessments, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `threadglass-compliance-${activeTenant.slug}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const downloadPolicyFile = () => {
    if (!canExport) {
      showToast('error', 'Active role lacks report export permission.');
      return;
    }
    const blob = new Blob([policyArtifact.content], { type: 'text/plain;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = policyArtifact.filename;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCreateAlert = (e: React.FormEvent) => {
    e.preventDefault();
    const res = createAlertRule({
      name: ruleName,
      metric: ruleMetric,
      threshold: ruleThreshold,
      severity: ruleSeverity,
      channel: ruleChannel,
    });
    if (res.ok) {
      setRuleName('');
    } else {
      showToast('error', res.message || 'Alert rule could not be created.');
    }
  };

  const handleCaptureSnapshot = (e: React.FormEvent) => {
    e.preventDefault();
    captureSnapshot(snapshotLabel || `Checkpoint #${snapshots.length + 1}`);
    setSnapshotLabel('');
  };

  const selectedScanner = hygieneScanners.find((s) => s.id === selectedScannerId);

  return (
    <div className="space-y-6 min-w-0">
      {/* Header Banner */}
      <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-1">
          <div className="text-[11px] font-mono uppercase tracking-[0.12em] text-[#22D3EE]">
            Capabilities &amp; Governance Command · {PLATFORM_CAPABILITY_CATALOG.length}{' '}
            Platform Modules + 12 Live Scanners
          </div>
          <h2 className="text-xl font-display font-semibold text-[#E9E7DF]">
            Threat Hunting, Compliance Readiness, Policy-as-Code &amp; SOAR Automation
          </h2>
          <p className="text-xs text-[#A3B1AC]">
            Run live deterministic scanners, query risky identities, assign bulk ownership, synthesize Terraform/Rego/MCP policies, manage alerts, and compare posture snapshots.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => navigate('onboarding')}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#22D3EE] whitespace-nowrap"
          >
            <Compass className="w-3.5 h-3.5 text-[#22D3EE]" />
            Onboarding Hub
          </button>
          <button
            type="button"
            onClick={() => captureSnapshot(`Quick Checkpoint (${mitigatedEdgeIds.length} cuts)`)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] whitespace-nowrap"
          >
            <Camera className="w-3.5 h-3.5" />
            Capture Snapshot
          </button>
        </div>
      </div>

      {/* Tab Navigation Bar */}
      <div
        className="flex flex-wrap gap-1.5 p-1.5 rounded-xl border border-[#293638] bg-[#11191B]"
        role="tablist"
        aria-label="Capabilities suite tabs"
      >
        {TAB_ITEMS.map(({ id, label, Icon }) => {
          const active = activeCapabilitiesTab === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => setActiveCapabilitiesTab(id)}
              className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-medium transition-colors whitespace-nowrap ${
                active
                  ? 'bg-[#18262E] text-[#22D3EE] border border-[#22D3EE]/45 font-semibold'
                  : 'text-[#A3B1AC] hover:text-[#E9E7DF] hover:bg-[#0B1012]/60'
              }`}
            >
              <Icon className="w-3.5 h-3.5 shrink-0" />
              <span>{label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: CAPABILITIES DIRECTORY & 12 LIVE HYGIENE SCANNERS */}
      {activeCapabilitiesTab === 'directory' && (
        <div className="space-y-6">
          {/* 12 Live Hygiene Scanners */}
          <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
                  12 Live Security &amp; Hygiene Diagnostics
                </h3>
                <p className="text-xs text-[#A3B1AC]">
                  Continuously evaluated against active nodes, edges, mitigations, and connector feeds.
                </p>
              </div>
              <span className="text-xs font-mono text-[#E99A65] tabular-nums">
                {hygieneScanners.filter((s) => s.count > 0).length}/12 Active Signals
              </span>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-3">
              {hygieneScanners.map((scan) => {
                const selected = scan.id === selectedScannerId;
                return (
                  <button
                    key={scan.id}
                    type="button"
                    onClick={() =>
                      setSelectedScannerId(selected ? null : scan.id)
                    }
                    className={`text-left rounded-xl border p-3.5 transition-colors space-y-2 ${
                      selected
                        ? 'border-[#22D3EE] bg-[#15242B]'
                        : 'border-[#293638] bg-[#0B1012] hover:border-[#86C7CF]/60'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <SeverityLabel severity={scan.severity} />
                      <span className="text-sm font-display font-semibold text-[#E9E7DF] tabular-nums">
                        {scan.count}
                      </span>
                    </div>
                    <div className="text-xs font-semibold text-[#E9E7DF]">
                      {scan.title}
                    </div>
                    <div className="text-[11px] text-[#A3B1AC] line-clamp-2">
                      {scan.summary}
                    </div>
                  </button>
                );
              })}
            </div>

            {selectedScanner && (
              <div className="rounded-xl border border-[#22D3EE]/35 bg-[#0B1012] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs">
                <div className="space-y-1">
                  <div className="font-semibold text-[#22D3EE]">
                    {selectedScanner.title} · {selectedScanner.count} Affected Item(s)
                  </div>
                  <p className="text-[#E9E7DF]">{selectedScanner.recommendation}</p>
                  {selectedScanner.affectedIds.length > 0 && (
                    <div className="font-mono text-[11px] text-[#A3B1AC] truncate max-w-2xl">
                      Affected IDs: {selectedScanner.affectedIds.slice(0, 8).join(', ')}
                    </div>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const nodeIdSet = new Set(nodes.map((n) => n.id));
                    const matchingNodeIds = selectedScanner.affectedIds.filter((id) =>
                      nodeIdSet.has(id),
                    );
                    setHuntFilter((prev) => ({
                      ...prev,
                      kind: 'all',
                      category: 'all',
                      environment: 'all',
                      minRisk: 0,
                      unownedOnly: false,
                      staleOnly: false,
                      searchText: '',
                      nodeIds: matchingNodeIds,
                    }));
                    setActivePresetHuntId('');
                    setActiveCapabilitiesTab('hunts');
                    if (matchingNodeIds.length === 0) {
                      showToast(
                        'info',
                        'Scanner references edge-only evidence; showing the full hunt graph.',
                      );
                    }
                  }}
                  className="px-3.5 py-2 rounded-md bg-[#22D3EE] text-[#061014] font-semibold shrink-0 whitespace-nowrap"
                >
                  Pivot to Threat Hunts
                </button>
              </div>
            )}
          </div>

          {/* 60-Module Searchable Platform Catalog */}
          <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
                  Full Platform Capability Directory ({filteredCapabilities.length} Modules)
                </h3>
                <p className="text-xs text-[#A3B1AC]">
                  Filter by operational pillar and click any capability to jump directly into its workflow.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <div className="relative min-w-[200px]">
                  <Search className="w-3.5 h-3.5 text-[#A3B1AC] absolute left-3 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={capSearch}
                    onChange={(e) => setCapSearch(e.target.value)}
                    placeholder="Filter 60+ capabilities..."
                    aria-label="Search platform capabilities"
                    className="w-full pl-9 pr-3 py-1.5 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] focus:outline-none focus:border-[#22D3EE]"
                  />
                </div>
                <select
                  value={capPillar}
                  onChange={(e) => setCapPillar(e.target.value)}
                  aria-label="Filter capability pillar"
                  className="px-3 py-1.5 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
                >
                  <option value="All">All 6 Pillars ({PLATFORM_CAPABILITY_CATALOG.length})</option>
                  <option value="Identity Hygiene">Identity Hygiene</option>
                  <option value="AI & MCP Governance">AI &amp; MCP Governance</option>
                  <option value="Path & Graph Analytics">Path &amp; Graph Analytics</option>
                  <option value="Zero-Trust Controls">Zero-Trust Controls</option>
                  <option value="Automation & SOAR">Automation &amp; SOAR</option>
                  <option value="Audit & Forensics">Audit &amp; Forensics</option>
                </select>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
              {filteredCapabilities.map((cap) => (
                <button
                  key={cap.id}
                  type="button"
                  onClick={() => launchCapability(cap)}
                  className="text-left rounded-xl border border-[#293638] bg-[#0B1012] p-3.5 hover:border-[#22D3EE]/70 transition-colors space-y-1.5"
                >
                  <div className="flex items-center justify-between gap-2 text-[10px] font-mono text-[#86C7CF]">
                    <span>{cap.pillar}</span>
                    <span className="text-[#E99A65]">Launch →</span>
                  </div>
                  <div className="text-xs font-semibold text-[#E9E7DF]">
                    {cap.name}
                  </div>
                  <div className="text-[11px] text-[#A3B1AC]">{cap.description}</div>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 2: THREAT HUNT PLAYBOOKS, QUERY BUILDER & BULK OWNERSHIP */}
      {activeCapabilitiesTab === 'hunts' && (
        <div className="space-y-5">
          {/* 8 Preset Hunt Buttons */}
          <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-3">
            <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
              8 Saved Threat Hunt Playbooks
            </h3>
            <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              {PRESET_THREAT_HUNTS.map((h) => {
                const active = h.id === activePresetHuntId;
                return (
                  <button
                    key={h.id}
                    type="button"
                    onClick={() => {
                      setActivePresetHuntId(h.id);
                      setHuntFilter({ ...h.filter, nodeIds: undefined });
                      setSelectedHuntNodeIds([]);
                    }}
                    className={`text-left rounded-lg border p-3 transition-colors space-y-1 ${
                      active
                        ? 'border-[#22D3EE] bg-[#15242B]'
                        : 'border-[#293638] bg-[#0B1012] hover:border-[#86C7CF]/50'
                    }`}
                  >
                    <div className="text-xs font-semibold text-[#E9E7DF]">
                      {h.name}
                    </div>
                    <div className="text-[11px] text-[#A3B1AC] line-clamp-2">
                      {h.description}
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Custom Graph Query Filter Bar */}
          <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="text-sm font-display font-semibold text-[#E9E7DF]">
                Query Parameters &amp; Bulk Ownership Assignment ({huntMatches.length}{' '}
                Matches)
              </div>
              <div className="flex flex-wrap items-center gap-2">
                {huntFilter.nodeIds && huntFilter.nodeIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      setHuntFilter((f) => ({ ...f, nodeIds: undefined }))
                    }
                    className="px-2.5 py-1.5 rounded-md border border-[#22D3EE]/50 bg-[#22D3EE]/10 text-[11px] font-mono text-[#22D3EE] hover:bg-[#22D3EE]/20 whitespace-nowrap"
                  >
                    Scanner pivot: {huntFilter.nodeIds.length} ID(s) · Clear
                  </button>
                )}
                <button
                  type="button"
                  onClick={exportHuntCsv}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#22D3EE] whitespace-nowrap"
                >
                  <Download className="w-3.5 h-3.5 text-[#22D3EE]" />
                  Export Hunt CSV
                </button>
              </div>
            </div>

            <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3 text-xs">
              <input
                type="text"
                value={huntFilter.searchText}
                onChange={(e) =>
                  setHuntFilter((f) => ({
                    ...f,
                    searchText: e.target.value,
                    nodeIds: undefined,
                  }))
                }
                placeholder="Search ID, name, owner..."
                aria-label="Threat hunt text query"
                className="px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
              />
              <select
                value={huntFilter.kind}
                onChange={(e) =>
                  setHuntFilter((f) => ({
                    ...f,
                    kind: e.target.value as ThreatHuntFilter['kind'],
                  }))
                }
                aria-label="Threat hunt node kind"
                className="px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
              >
                <option value="all">All Node Kinds</option>
                <option value="identity">Identities Only</option>
                <option value="resource">Resources Only</option>
              </select>
              <select
                value={huntFilter.environment}
                onChange={(e) =>
                  setHuntFilter((f) => ({
                    ...f,
                    environment: e.target.value as ThreatHuntFilter['environment'],
                  }))
                }
                aria-label="Threat hunt environment"
                className="px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
              >
                <option value="all">All Environments</option>
                <option value="production">Production</option>
                <option value="staging">Staging</option>
                <option value="development">Development</option>
              </select>
              <select
                value={huntFilter.category}
                onChange={(e) =>
                  setHuntFilter((f) => ({ ...f, category: e.target.value }))
                }
                aria-label="Threat hunt category"
                className="px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
              >
                <option value="all">All Categories</option>
                <option value="ai_agent">AI Agent</option>
                <option value="agent_sub">AI Sub-Agent</option>
                <option value="mcp_server">MCP Server</option>
                <option value="service">Service Account</option>
                <option value="oauth_app">OAuth App</option>
                <option value="external">External Vendor</option>
                <option value="api_token">API Token</option>
              </select>
              <div className="flex items-center gap-3 px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012]">
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={huntFilter.unownedOnly}
                    onChange={(e) =>
                      setHuntFilter((f) => ({ ...f, unownedOnly: e.target.checked }))
                    }
                  />
                  <span>Unowned</span>
                </label>
                <label className="inline-flex items-center gap-1.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={huntFilter.staleOnly}
                    onChange={(e) =>
                      setHuntFilter((f) => ({ ...f, staleOnly: e.target.checked }))
                    }
                  />
                  <span>Stale</span>
                </label>
              </div>
            </div>

            {/* Bulk Owner Assignment Bar */}
            <form
              onSubmit={handleBulkOwnerApply}
              className="rounded-lg border border-[#293638] bg-[#0B1012] p-3 flex flex-wrap items-center gap-2.5 text-xs"
            >
              <UserPlus className="w-4 h-4 text-[#E99A65]" />
              <span className="text-[#A3B1AC] tabular-nums">
                {selectedHuntNodeIds.length} node(s) selected
              </span>
              <input
                type="text"
                value={bulkOwnerInput}
                onChange={(e) => setBulkOwnerInput(e.target.value)}
                placeholder="Assign steward name (e.g. Elena Rostova)..."
                aria-label="Bulk owner name"
                className="flex-1 min-w-[200px] px-3 py-1.5 rounded border border-[#293638] bg-[#11191B] text-[#E9E7DF]"
              />
              <button
                type="submit"
                disabled={selectedHuntNodeIds.length === 0 || bulkOwnerInput.trim().length < 2}
                className="px-3.5 py-1.5 rounded bg-[#E99A65] text-[#0B1012] font-semibold disabled:opacity-40 whitespace-nowrap"
              >
                Assign Live Owner
              </button>
            </form>

            {/* Results Table */}
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs border-collapse">
                <thead>
                  <tr className="border-b border-[#293638] text-[#A3B1AC] font-mono text-[11px]">
                    <th className="py-2 pr-3">Select</th>
                    <th className="py-2 pr-3">Node</th>
                    <th className="py-2 pr-3">Category · Env</th>
                    <th className="py-2 pr-3">Owner</th>
                    <th className="py-2 pr-3">Risk</th>
                    <th className="py-2 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#293638]/70">
                  {huntMatches.map((m) => {
                    const checked = selectedHuntNodeIds.includes(m.node.id);
                    const pinned = watchlistedNodeIds.includes(m.node.id);
                    return (
                      <tr key={m.node.id} className="hover:bg-[#182326]/40">
                        <td className="py-2.5 pr-3">
                          <input
                            type="checkbox"
                            checked={checked}
                            aria-label={`Select ${m.node.displayName}`}
                            onChange={() =>
                              setSelectedHuntNodeIds((prev) =>
                                checked
                                  ? prev.filter((id) => id !== m.node.id)
                                  : [...prev, m.node.id],
                              )
                            }
                          />
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="font-medium text-[#E9E7DF]">
                            {m.node.displayName}
                          </div>
                          <div className="font-mono text-[10px] text-[#A3B1AC]">
                            {m.node.id}
                          </div>
                        </td>
                        <td className="py-2.5 pr-3 font-mono text-[11px] text-[#A3B1AC]">
                          {m.node.category} · {m.node.environment}
                        </td>
                        <td className="py-2.5 pr-3 text-[#E9E7DF]">
                          {m.node.owner ?? (
                            <span className="text-[#FB7185] font-mono">UNOWNED</span>
                          )}
                        </td>
                        <td className="py-2.5 pr-3">
                          <div className="flex items-center gap-2">
                            <SeverityLabel severity={m.severity} />
                            <span className="font-mono tabular-nums text-[#E9E7DF]">
                              {m.riskScore}
                            </span>
                          </div>
                        </td>
                        <td className="py-2.5 text-right space-x-1.5 whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => toggleWatchlistNode(m.node.id)}
                            className={`inline-flex items-center gap-1 px-2.5 py-1 rounded border text-[11px] ${
                              pinned
                                ? 'border-[#E99A65] text-[#E99A65] bg-[#E99A65]/10'
                                : 'border-[#293638] text-[#A3B1AC] hover:text-[#E9E7DF]'
                            }`}
                          >
                            <Bookmark className="w-3 h-3" />
                            {pinned ? 'Pinned' : 'Watchlist'}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              navigate('thread-map', { focusNodeId: m.node.id })
                            }
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-[#293638] text-[11px] text-[#22D3EE] hover:border-[#22D3EE]"
                          >
                            <Network className="w-3 h-3" /> Map
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: COMPLIANCE FRAMEWORKS */}
      {activeCapabilitiesTab === 'compliance' && (
        <div className="space-y-5">
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            {complianceAssessments.map((fw) => {
              const active = fw.id === activeFramework.id;
              return (
                <button
                  key={fw.id}
                  type="button"
                  onClick={() => setActiveFrameworkId(fw.id)}
                  className={`text-left rounded-xl border p-4 transition-colors space-y-2 ${
                    active
                      ? 'border-[#22D3EE] bg-[#15242B]'
                      : 'border-[#293638] bg-[#11191B] hover:border-[#86C7CF]/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[#E9E7DF]">
                      {fw.name}
                    </span>
                    <span className="text-base font-display font-semibold text-[#22D3EE] tabular-nums">
                      {fw.readinessPct}%
                    </span>
                  </div>
                  <div className="text-[11px] text-[#A3B1AC]">{fw.subtitle}</div>
                  <div className="text-[11px] font-mono text-[#34D399] tabular-nums">
                    {fw.passingCount}/{fw.totalCount} Controls PASS
                  </div>
                </button>
              );
            })}
          </div>

          <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="text-base font-display font-semibold text-[#E9E7DF]">
                  {activeFramework.name} — Live Control Verification
                </h3>
                <p className="text-xs text-[#A3B1AC]">{activeFramework.subtitle}</p>
              </div>
              <button
                type="button"
                onClick={downloadComplianceBundle}
                disabled={!canExport}
                title={!canExport ? 'Role lacks export permission' : undefined}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#22D3EE] text-[#061014] text-xs font-semibold hover:bg-[#67e8f9] disabled:opacity-40 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Export Compliance Bundle
              </button>
            </div>

            <div className="space-y-2.5">
              {activeFramework.controls.map((ctrl) => (
                <div
                  key={ctrl.controlId}
                  className="rounded-xl border border-[#293638] bg-[#0B1012] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                >
                  <div className="space-y-1">
                    <div className="flex items-center gap-2.5 text-xs">
                      <span className="font-mono font-semibold text-[#E99A65]">
                        {ctrl.controlId}
                      </span>
                      <span className="font-semibold text-[#E9E7DF]">
                        {ctrl.title}
                      </span>
                    </div>
                    <p className="text-xs text-[#A3B1AC]">{ctrl.evidenceSummary}</p>
                    <div className="text-[11px] font-mono text-[#86C7CF]">
                      Guidance: {ctrl.remediationHint}
                    </div>
                  </div>
                  <span
                    className={`px-3 py-1 rounded-md border text-[11px] font-mono font-semibold shrink-0 self-start sm:self-center ${
                      ctrl.status === 'PASS'
                        ? 'border-[#34D399]/40 bg-[#34D399]/10 text-[#34D399]'
                        : ctrl.status === 'PARTIAL'
                          ? 'border-[#FBBF24]/40 bg-[#FBBF24]/10 text-[#FBBF24]'
                          : 'border-[#FB7185]/45 bg-[#FB7185]/12 text-[#FB7185]'
                    }`}
                  >
                    {ctrl.status}
                  </span>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* TAB 4: POLICY-AS-CODE & IAC GENERATORS */}
      {activeCapabilitiesTab === 'iac' && (
        <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <h3 className="text-base font-display font-semibold text-[#E9E7DF]">
                Policy-as-Code &amp; Least-Privilege Synthesizers
              </h3>
              <p className="text-xs text-[#A3B1AC]">
                Automatically generated from active critical findings, PathSpec invariants, and simulated bridge cuts.
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard?.writeText(policyArtifact.content).catch(() => {
                    showToast('error', 'Clipboard copy failed. Copy the policy manually or allow clipboard access.');
                  });
                  setCopiedPolicy(true);
                  window.setTimeout(() => {
                    if (mountedRef.current) setCopiedPolicy(false);
                  }, 2000);
                }}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF] hover:border-[#22D3EE] whitespace-nowrap"
              >
                {copiedPolicy ? (
                  <Check className="w-3.5 h-3.5 text-[#34D399]" />
                ) : (
                  <Copy className="w-3.5 h-3.5 text-[#22D3EE]" />
                )}
                {copiedPolicy ? 'Copied' : 'Copy Code'}
              </button>
              <button
                type="button"
                onClick={downloadPolicyFile}
                disabled={!canExport}
                title={!canExport ? 'Role lacks export permission' : undefined}
                className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-md bg-[#E99A65] text-[#0B1012] text-xs font-semibold hover:bg-[#e58a4d] disabled:opacity-40 whitespace-nowrap"
              >
                <Download className="w-3.5 h-3.5" />
                Download {policyArtifact.filename}
              </button>
            </div>
          </div>

          <div className="flex flex-wrap gap-2" role="tablist" aria-label="Policy format switcher">
            {(
              [
                { id: 'terraform_iam', label: 'Terraform AWS IAM' },
                { id: 'opa_rego', label: 'OPA Rego' },
                { id: 'k8s_rbac', label: 'Kubernetes NetworkPolicy' },
                { id: 'mcp_allowlist', label: 'MCP Allowlist JSON' },
                { id: 'github_actions', label: 'GitHub Actions CI' },
                { id: 'markdown_brief', label: 'Markdown Brief' },
              ] as Array<{ id: PolicyArtifactFormat; label: string }>
            ).map((fmt) => (
              <button
                key={fmt.id}
                type="button"
                role="tab"
                aria-selected={policyFormat === fmt.id}
                onClick={() => setPolicyFormat(fmt.id)}
                className={`px-3 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                  policyFormat === fmt.id
                    ? 'bg-[#22D3EE] text-[#061014] font-semibold'
                    : 'bg-[#0B1012] text-[#A3B1AC] border border-[#293638] hover:text-[#E9E7DF]'
                }`}
              >
                {fmt.label}
              </button>
            ))}
          </div>

          <div className="rounded-xl border border-[#293638] bg-[#06090D] p-4 space-y-2">
            <div className="flex items-center justify-between text-[11px] font-mono text-[#86C7CF]">
              <span>{policyArtifact.filename}</span>
              <span>{policyArtifact.language.toUpperCase()}</span>
            </div>
            <pre className="text-xs font-mono text-[#BCE4D3] overflow-x-auto leading-relaxed">
              {policyArtifact.content}
            </pre>
          </div>
        </div>
      )}

      {/* TAB 5: ALERT RULES, WATCHLIST & SOAR WEBHOOKS */}
      {activeCapabilitiesTab === 'alerts' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
          {/* Left: Alert Rule Builder + Active Queue */}
          <div className="min-w-0 lg:col-span-7 space-y-5">
            <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
              <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
                Create Posture Drift Alert Rule
              </h3>
              <form onSubmit={handleCreateAlert} className="grid sm:grid-cols-2 gap-3 text-xs">
                <input
                  type="text"
                  value={ruleName}
                  onChange={(e) => setRuleName(e.target.value)}
                  placeholder="Rule name (e.g. Unowned Identities > 3)"
                  aria-label="New alert rule name"
                  className="sm:col-span-2 px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
                />
                <select
                  value={ruleMetric}
                  onChange={(e) => setRuleMetric(e.target.value as AlertRuleMetric)}
                  aria-label="Alert rule metric"
                  className="px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
                >
                  <option value="unowned_identities">Unowned Identities Count</option>
                  <option value="critical_findings">Critical Findings Count</option>
                  <option value="failing_pathspecs">Failing PathSpec Invariants</option>
                  <option value="degraded_connectors">Degraded Connectors Count</option>
                  <option value="expired_grants">Expired Active Grants</option>
                  <option value="mean_risk_score">Mean Finding Risk Score</option>
                </select>
                <div className="flex gap-2">
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={ruleThreshold}
                    onChange={(e) => setRuleThreshold(Number(e.target.value))}
                    aria-label="Alert threshold"
                    className="w-24 px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-[#E9E7DF] tabular-nums"
                  />
                  <select
                    value={ruleChannel}
                    onChange={(e) =>
                      setRuleChannel(
                        e.target.value as 'slack' | 'pagerduty' | 'webhook',
                      )
                    }
                    aria-label="Alert routing channel"
                    className="flex-1 px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
                  >
                    <option value="slack">Slack</option>
                    <option value="pagerduty">PagerDuty</option>
                    <option value="webhook">SOAR Webhook</option>
                  </select>
                </div>
                <select
                  value={ruleSeverity}
                  onChange={(e) => setRuleSeverity(e.target.value as Severity)}
                  aria-label="Alert severity"
                  className="px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
                >
                  <option value="critical">Critical Severity</option>
                  <option value="high">High Severity</option>
                  <option value="medium">Medium Severity</option>
                </select>
                <button
                  type="submit"
                  disabled={ruleName.trim().length < 3}
                  className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-md bg-[#22D3EE] text-[#061014] font-semibold disabled:opacity-40 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5" /> Add Alert Rule
                </button>
              </form>

              <div className="divide-y divide-[#293638]">
                {alertRules.map((r) => (
                  <div
                    key={r.id}
                    className="py-2.5 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-medium text-[#E9E7DF] truncate">
                        {r.name}
                      </div>
                      <div className="font-mono text-[10px] text-[#A3B1AC]">
                        {r.metric} &gt;= {r.threshold} · {r.channel.toUpperCase()}
                      </div>
                    </div>
                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => toggleAlertRule(r.id)}
                        className={`px-2.5 py-1 rounded border text-[11px] font-mono ${
                          r.enabled
                            ? 'border-[#34D399]/50 text-[#34D399] bg-[#34D399]/10'
                            : 'border-[#293638] text-[#A3B1AC]'
                        }`}
                      >
                        {r.enabled ? 'ARMED' : 'PAUSED'}
                      </button>
                      <button
                        type="button"
                        onClick={() => deleteAlertRule(r.id)}
                        aria-label={`Delete alert rule ${r.name}`}
                        className="p-1.5 text-[#FB7185] hover:bg-[#182326] rounded"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            {/* Active Triggered Alert Triage Queue */}
            <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-3">
              <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
                Live Triggered Alerts ({alertNotifications.length})
              </h3>
              {alertNotifications.length === 0 ? (
                <div className="text-xs text-[#34D399] flex items-center gap-2 py-2">
                  <ShieldCheck className="w-4 h-4" />
                  Zero armed alert thresholds currently breached.
                </div>
              ) : (
                <div className="space-y-2.5">
                  {alertNotifications.map((al) => (
                    <div
                      key={al.id}
                      className="rounded-lg border border-[#293638] bg-[#0B1012] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <SeverityLabel severity={al.severity} />
                          <span className="font-semibold text-[#E9E7DF]">
                            {al.title}
                          </span>
                        </div>
                        <p className="text-[#A3B1AC]">{al.message}</p>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        {al.status === 'open' && (
                          <button
                            type="button"
                            onClick={() => acknowledgeAlert(al.id)}
                            className="px-2.5 py-1.5 rounded border border-[#FBBF24]/50 text-[#FBBF24] text-[11px] font-medium whitespace-nowrap"
                          >
                            Acknowledge
                          </button>
                        )}
                        {al.status !== 'resolved' ? (
                          <button
                            type="button"
                            onClick={() => resolveAlert(al.id)}
                            className="px-2.5 py-1.5 rounded bg-[#34D399] text-[#061014] text-[11px] font-semibold whitespace-nowrap"
                          >
                            Resolve
                          </button>
                        ) : (
                          <span className="text-[11px] font-mono text-[#34D399]">
                            RESOLVED
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Right: Watchlist + HMAC Signed Webhook Simulator */}
          <div className="min-w-0 lg:col-span-5 space-y-5">
            <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
                  Pinned Identity &amp; Asset Watchlist ({watchlistedNodeIds.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setActiveCapabilitiesTab('hunts')}
                  className="text-xs text-[#22D3EE] hover:underline"
                >
                  Add from Hunts
                </button>
              </div>
              <div className="space-y-2">
                {watchlistedNodeIds.map((nid) => {
                  const node = nodes.find((n) => n.id === nid);
                  if (!node) return null;
                  return (
                    <div
                      key={nid}
                      className="rounded-lg border border-[#293638] bg-[#0B1012] p-3 flex items-center justify-between gap-2 text-xs"
                    >
                      <div className="min-w-0">
                        <div className="font-medium text-[#E9E7DF] truncate">
                          {node.displayName}
                        </div>
                        <div className="font-mono text-[10px] text-[#A3B1AC]">
                          {node.category} · {node.owner ?? 'UNOWNED'}
                        </div>
                      </div>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <button
                          type="button"
                          onClick={() => navigate('thread-map', { focusNodeId: nid })}
                          className="px-2 py-1 rounded border border-[#293638] text-[11px] text-[#22D3EE]"
                        >
                          Map
                        </button>
                        <button
                          type="button"
                          onClick={() => toggleWatchlistNode(nid)}
                          aria-label={`Remove ${node.displayName} from watchlist`}
                          className="px-2 py-1 rounded border border-[#293638] text-[11px] text-[#A3B1AC] hover:text-[#FB7185]"
                        >
                          Unpin
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-3">
              <h3 className="text-sm font-display font-semibold text-[#E9E7DF]">
                Signed SOAR Webhook Simulator
              </h3>
              <div className="space-y-2 text-xs">
                <input
                  type="url"
                  value={webhookUrl}
                  onChange={(e) => setWebhookUrl(e.target.value)}
                  aria-label="SOAR webhook HTTPS URL"
                  className="w-full px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-[#E9E7DF] font-mono text-[11px]"
                />
                <input
                  type="password"
                  value={webhookSecret}
                  onChange={(e) => setWebhookSecret(e.target.value)}
                  aria-label="Webhook HMAC signing secret"
                  placeholder="Webhook signing secret (HMAC-SHA256)"
                  autoComplete="off"
                  className="w-full px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-[#E9E7DF] font-mono text-[11px]"
                />
                <div className="flex gap-2">
                  <select
                    value={webhookEventType}
                    onChange={(e) => setWebhookEventType(e.target.value)}
                    aria-label="Webhook event type"
                    className="flex-1 px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
                  >
                    <option value="posture.exposure.alert">posture.exposure.alert</option>
                    <option value="pathspec.regression">pathspec.regression</option>
                    <option value="remediation.verified">remediation.verified</option>
                  </select>
                  <button
                    type="button"
                    onClick={() =>
                      setWebhookTestOutput(
                        buildSignedWebhookPayload({
                          tenantSlug: activeTenant.slug,
                          endpointUrl: webhookUrl,
                          eventType: webhookEventType,
                          findingsCount: findings.length,
                          failingPathSpecs: rules.filter(
                            (r) => latestResults[r.id]?.outcome === 'FAIL',
                          ).length,
                          secret: webhookSecret,
                        }),
                      )
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-md bg-[#E99A65] text-[#0B1012] font-semibold whitespace-nowrap"
                  >
                    <Send className="w-3.5 h-3.5" /> Test Sign
                  </button>
                </div>
              </div>

              {webhookTestOutput && (
                <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-3 space-y-1.5 text-[11px] font-mono">
                  <div
                    className={
                      webhookTestOutput.validUrl ? 'text-[#34D399]' : 'text-[#FB7185]'
                    }
                  >
                    {webhookTestOutput.validUrl
                      ? 'HTTPS URL Verified · HMAC-SHA256 X-Threadglass-Signature:'
                      : 'Provide a public https:// endpoint URL'}
                  </div>
                  <div className="text-[#A3B1AC]">
                    Client-side simulator only — keep production signing secrets on the server.
                  </div>
                  <div className="text-[#22D3EE] break-all">
                    {webhookTestOutput.signatureHeader}
                  </div>
                  <pre className="text-[#A3B1AC] overflow-x-auto pt-1">
                    {webhookTestOutput.payloadJson}
                  </pre>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* TAB 6: POSTURE TIME-MACHINE & SNAPSHOT DIFFS */}
      {activeCapabilitiesTab === 'snapshots' && (
        <div className="space-y-5">
          <div className="rounded-xl border border-[#293638] bg-[#11191B] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-display font-semibold text-[#E9E7DF]">
                Capture Point-in-Time Workspace Snapshot
              </h3>
              <p className="text-xs text-[#A3B1AC]">
                Freeze graph metrics, PathSpec outcomes, and active mitigations to track improvement over time.
              </p>
            </div>
            <form onSubmit={handleCaptureSnapshot} className="flex flex-wrap gap-2">
              <input
                type="text"
                value={snapshotLabel}
                onChange={(e) => setSnapshotLabel(e.target.value)}
                placeholder="Snapshot label (e.g. Post-Cut Verification)"
                aria-label="Snapshot label"
                className="min-w-[220px] px-3 py-2 rounded-md border border-[#293638] bg-[#0B1012] text-xs text-[#E9E7DF]"
              />
              <button
                type="submit"
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-md bg-[#22D3EE] text-[#061014] text-xs font-semibold hover:bg-[#67e8f9] whitespace-nowrap"
              >
                <Camera className="w-3.5 h-3.5" /> Capture Now
              </button>
            </form>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
            <div className="min-w-0 lg:col-span-5 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-3">
              <h4 className="text-sm font-display font-semibold text-[#E9E7DF]">
                Saved Checkpoints ({snapshots.length})
              </h4>
              <div className="space-y-2">
                {snapshots.map((s) => (
                  <div
                    key={s.id}
                    className="rounded-lg border border-[#293638] bg-[#0B1012] p-3 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#E9E7DF] truncate">
                        {s.label}
                      </div>
                      <div className="font-mono text-[10px] text-[#A3B1AC] tabular-nums">
                        Findings: {s.openFindingsCount} · Risk: {s.meanRiskScore} · PathSpecs:{' '}
                        {s.passingPathSpecs}/{s.totalPathSpecs}
                      </div>
                    </div>
                    {snapshots.length > 1 && (
                      <button
                        type="button"
                        onClick={() => deleteSnapshot(s.id)}
                        aria-label={`Delete snapshot ${s.label}`}
                        className="p-1.5 text-[#A3B1AC] hover:text-[#FB7185]"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </div>

            <div className="min-w-0 lg:col-span-7 rounded-xl border border-[#293638] bg-[#11191B] p-5 space-y-4">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <h4 className="text-sm font-display font-semibold text-[#E9E7DF]">
                  Snapshot A vs Snapshot B Diff Matrix
                </h4>
                <div className="flex flex-wrap gap-2 text-xs">
                  <select
                    value={effectiveBaseline?.id ?? ''}
                    onChange={(e) => setCompareBaselineId(e.target.value)}
                    aria-label="Baseline snapshot"
                    className="px-2.5 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
                  >
                    {snapshots.map((s) => (
                      <option key={s.id} value={s.id}>
                        A: {s.label}
                      </option>
                    ))}
                  </select>
                  <select
                    value={effectiveTarget?.id ?? ''}
                    onChange={(e) => setCompareTargetId(e.target.value)}
                    aria-label="Target snapshot"
                    className="px-2.5 py-1.5 rounded border border-[#293638] bg-[#0B1012] text-[#E9E7DF]"
                  >
                    {snapshots.map((s) => (
                      <option key={s.id} value={s.id}>
                        B: {s.label}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {snapshotDiff && (
                <>
                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-xs">
                    <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-3">
                      <div className="text-[10px] font-mono text-[#A3B1AC]">
                        FINDINGS DELTA
                      </div>
                      <div className="text-lg font-display font-semibold text-[#E9E7DF] tabular-nums">
                        {snapshotDiff.findingsDelta > 0
                          ? `+${snapshotDiff.findingsDelta}`
                          : snapshotDiff.findingsDelta}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-3">
                      <div className="text-[10px] font-mono text-[#A3B1AC]">
                        MEAN RISK DELTA
                      </div>
                      <div className="text-lg font-display font-semibold text-[#22D3EE] tabular-nums">
                        {snapshotDiff.riskDelta > 0
                          ? `+${snapshotDiff.riskDelta}`
                          : snapshotDiff.riskDelta}
                      </div>
                    </div>
                    <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-3">
                      <div className="text-[10px] font-mono text-[#A3B1AC]">
                        PASSING PATHSPECS
                      </div>
                      <div className="text-lg font-display font-semibold text-[#34D399] tabular-nums">
                        {snapshotDiff.passingRulesDelta > 0
                          ? `+${snapshotDiff.passingRulesDelta}`
                          : snapshotDiff.passingRulesDelta}
                      </div>
                    </div>
                  </div>

                  <div className="rounded-lg border border-[#293638] bg-[#0B1012] p-3.5 text-xs space-y-1.5">
                    <div className="font-semibold text-[#E9E7DF] inline-flex items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[#34D399]" />
                      Resolved ({snapshotDiff.resolvedFindingIds.length}) · New Findings ({snapshotDiff.newFindingIds.length}) · New Mitigations ({snapshotDiff.newlyAddedMitigations.length})
                    </div>
                    <p className="font-mono text-[11px] text-[#A3B1AC] break-words">
                      {snapshotDiff.resolvedFindingIds.length > 0 ||
                      snapshotDiff.newFindingIds.length > 0 ||
                      snapshotDiff.newlyAddedMitigations.length > 0
                        ? [
                            snapshotDiff.resolvedFindingIds.length > 0
                              ? `Resolved: ${snapshotDiff.resolvedFindingIds.join(', ')}`
                              : '',
                            snapshotDiff.newFindingIds.length > 0
                              ? `New: ${snapshotDiff.newFindingIds.join(', ')}`
                              : '',
                            snapshotDiff.newlyAddedMitigations.length > 0
                              ? `Mitigations added: ${snapshotDiff.newlyAddedMitigations.join(', ')}`
                              : '',
                            snapshotDiff.newlyFailingRules.length > 0
                              ? `Rules failing: ${snapshotDiff.newlyFailingRules.join(', ')}`
                              : '',
                            snapshotDiff.newlyPassingRules.length > 0
                              ? `Rules passing: ${snapshotDiff.newlyPassingRules.join(', ')}`
                              : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')
                        : 'Capture a baseline before running mitigations in Counterfactual Lab or 3D Telemetry Hub to compare reductions side-by-side.'}
                    </p>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
