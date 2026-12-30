import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { AuthUser } from '../lib/authClient';
import { friendlyErrorMessage } from '../components/ui';
import { pageFromPath, pathForPage } from '../lib/routes';
import {
  AuditEvent,
  EvidenceRecord,
  ExposureFinding,
  GraphEdge,
  GraphNode,
  IntegrationConnector,
  PathSpecExecutionResult,
  PathSpecRule,
  RemediationActionType,
  RemediationPlan,
  SimulationScenario,
  TenantRole,
  TenantWorkspace,
} from '../engine/types';
import {
  buildSeedEvidenceAndAudit,
  NORTHSTAR_WORKSPACE,
  SEED_EDGES,
  SEED_INTEGRATIONS,
  SEED_NODES,
  SEED_PATHSPEC_RULES,
  SEED_REMEDIATIONS,
  SEED_SCENARIOS,
} from '../engine/seed';
import { deriveFindingsFromGraph } from '../engine/risk';
import {
  evaluatePathSpecRule,
  parseAndValidatePathSpecYaml,
  simulateRemediationAndVerify,
} from '../engine/pathspec';
import {
  canApproveRemediation,
  canPerformAction,
  computeTamperEvidentHash,
  sanitizeUntrustedMetadata,
  WorkspacePermission,
} from '../engine/security';
import { isTenantRole } from '../engine/rbac';
import { auditChainPayload, evidenceChainPayload } from '../engine/integrity';
import {
  browserStorage,
  DEFAULT_PREFERENCES,
  PersistedTenantSlice,
  readStoredJson,
  STORAGE_KEYS,
  tenantKey,
  validatePreferences,
  validateTenantSlice,
  validateTenants,
  writeStoredJsonWithRecovery,
  WorkspacePreferences,
} from '../engine/persistence';
import {
  onAuthStateChanged,
  refreshAuthUser,
  sendVerificationEmail,
  signInWithEmail,
  signOutUser,
  signUpWithEmail,
  testConnection,
  verifyEmailToken,
} from '../lib/authClient';
import { csrfTokenHeader } from '../lib/csrf';
import {
  acceptInviteToken,
  appendAuditAndEvidenceToCloud,
  bootstrapUserAndDefaultTenant,
  createCustomTenant,
  createInviteInCloud,
  loadTenantCloudWorkspace,
  loadUserTenants,
  revokeInviteInCloud,
  savePathSpecRuleToCloud,
  saveRemediationToCloud,
  saveSimulationToCloud,
  updateRemediationTransitionInCloud,
  updateTenantSettingsInCloud,
} from '../lib/workspaceApi';

const isCloudTenantId = (tenantId: string): boolean =>
  tenantId !== NORTHSTAR_WORKSPACE.id &&
  !tenantId.startsWith('local-') &&
  !tenantId.startsWith('wiz-');

import { computeBlastRadius } from '../engine/graph';
import { getPlanEntitlements } from '../engine/plans';
import { reportBillingUsage } from '../lib/billingApi';
import {
  buildPathSpecYamlFromTemplate,
  slugifyOrganization,
  validateWizardStep,
  WizardConfigState,
} from '../engine/wizard';
import {
  buildOnboardingChecklist,
  computeOnboardingProgress,
  GUIDED_TOUR_STAGES,
  ONBOARDING_ROLE_PROFILES,
  OnboardingChecklistStep,
  OnboardingPersonaId,
  TeamInviteRecord,
  validateTeamInviteEmail,
} from '../engine/onboarding';
import {
  AlertNotification,
  AlertRule,
  AlertRuleMetric,
  captureWorkspaceSnapshot,
  DEFAULT_ALERT_RULES,
  evaluateAlertRules,
  WorkspaceSnapshotRecord,
} from '../engine/capabilities';

export type CapabilitiesTabId =
  | 'directory'
  | 'hunts'
  | 'compliance'
  | 'iac'
  | 'alerts'
  | 'snapshots';

export type WorkspaceThemeAccent = 'copper' | 'cyan' | 'emerald';
export type WorkspaceDensity = 'comfortable' | 'compact';

export type WorkspacePageId =
  | 'overview'
  | 'onboarding'
  | 'capabilities'
  | 'telemetry-3d'
  | 'config-wizard'
  | 'identities'
  | 'thread-map'
  | 'exposure-paths'
  | 'counterfactual'
  | 'pathspec'
  | 'findings'
  | 'remediation'
  | 'evidence'
  | 'integrations'
  | 'reports'
  | 'billing'
  | 'admin';

export interface OperatorPersona {
  id: string;
  name: string;
  role: TenantRole;
  title: string;
}

export const OPERATOR_PERSONAS: OperatorPersona[] = [
  {
    id: 'elena-rostova-eng',
    name: 'Elena Rostova (Staff SecEng)',
    role: 'engineer',
    title: 'Staff Security Engineer',
  },
  {
    id: 'marcus-vance-ciso',
    name: 'Marcus Vance (CISO)',
    role: 'ciso',
    title: 'Chief Information Security Officer',
  },
  {
    id: 'claire-audit-lead',
    name: 'Claire Moreau (Compliance)',
    role: 'auditor',
    title: 'GRC & Audit Lead',
  },
  {
    id: 'devon-brooks-devops',
    name: 'Devon Brooks (Platform SRE)',
    role: 'engineer',
    title: 'Platform Infrastructure SRE',
  },
  {
    id: 'observer-guest',
    name: 'Read-Only Observer',
    role: 'observer',
    title: 'Read-Only Stakeholder',
  },
  {
    id: 'analyst-exposure-sim',
    name: 'Analyst (Exposure Lab)',
    role: 'analyst',
    title: 'Exposure & Counterfactual Analyst',
  },
];

export interface NavigationOptions {
  focusNodeId?: string;
  findingId?: string;
  ruleId?: string;
  remediationId?: string;
  capTab?: CapabilitiesTabId;
  /** Replace the current history entry instead of pushing (role redirects). */
  replace?: boolean;
}

interface ActionResult {
  ok: boolean;
  message: string;
}

interface WorkspaceContextValue {
  // Landing vs App mode
  enteredWorkspace: boolean;
  enterWorkspace: (page?: WorkspacePageId) => void;
  exitToLanding: () => void;

  // Navigation & cross-page selection
  activePage: WorkspacePageId;
  navigate: (page: WorkspacePageId, opts?: NavigationOptions) => void;
  selectedNodeId: string | null;
  setSelectedNodeId: (id: string | null) => void;
  selectedFindingId: string | null;
  setSelectedFindingId: (id: string | null) => void;
  selectedRuleId: string | null;
  setSelectedRuleId: (id: string | null) => void;
  selectedRemediationId: string | null;
  setSelectedRemediationId: (id: string | null) => void;

  // AI Analyst Drawer
  analystOpen: boolean;
  setAnalystOpen: (open: boolean) => void;
  analystPrompt: string;
  setAnalystPrompt: (prompt: string) => void;
  analystFocusNodeId: string | null;
  openAnalystWithPrompt: (prompt: string, focusNodeId?: string) => void;

  // Auth & Cloud Sync
  user: AuthUser | null;
  authLoading: boolean;
  hydratingTenant: boolean;
  apiReachable: boolean;
  handleSignIn: () => Promise<void>;
  handleSignOut: () => Promise<void>;
  authModalOpen: boolean;
  closeAuthModal: () => void;
  submitAuth: (params: {
    mode: 'signin' | 'signup';
    email: string;
    password: string;
    displayName?: string;
  }) => Promise<ActionResult>;
  verificationRequired: boolean;
  resendVerificationEmail: () => Promise<ActionResult>;

  // Tenant & RBAC Persona
  tenants: TenantWorkspace[];
  activeTenant: TenantWorkspace;
  switchTenant: (tenantId: string) => void;
  createOrganization: (name: string, plan: TenantWorkspace['plan']) => Promise<ActionResult>;
  updateTenantSettings: (updates: Partial<Pick<TenantWorkspace, 'name' | 'plan' | 'retentionDays' | 'aiEnabled'>>) => Promise<void>;
  /** Aligns the local tenant record with the server-authoritative effective plan. */
  syncTenantPlan: (plan: TenantWorkspace['plan']) => void;
  activeOperator: OperatorPersona;
  setActiveOperatorById: (id: string) => void;
  hasPermission: (perm: WorkspacePermission) => boolean;

  // Graph & Derived Security State
  nodes: GraphNode[];
  edges: GraphEdge[];
  mitigatedEdgeIds: string[];
  findings: ExposureFinding[];
  rules: PathSpecRule[];
  latestResults: Record<string, PathSpecExecutionResult>;
  executionHistory: PathSpecExecutionResult[];
  scenarios: SimulationScenario[];
  remediations: RemediationPlan[];
  evidence: EvidenceRecord[];
  auditLogs: AuditEvent[];
  integrations: IntegrationConnector[];

  // Toast / Status Banner
  toastMessage: { type: 'success' | 'error' | 'info'; text: string } | null;
  dismissToast: () => void;
  showToast: (type: 'success' | 'error' | 'info', text: string) => void;

  // Mutations
  toggleMitigatedEdge: (edgeId: string) => void;
  applyMitigationSet: (edgeIds: string[]) => void;
  resetMitigations: () => void;
  runPathSpecRule: (ruleId: string, customMitigatedIds?: string[]) => PathSpecExecutionResult | null;
  runAllPathSpecRules: () => PathSpecExecutionResult[];
  upsertPathSpecRule: (yamlText: string) => Promise<ActionResult>;
  saveScenario: (scenario: Omit<SimulationScenario, 'id' | 'createdAt'>) => Promise<SimulationScenario>;
  createRemediationDraft: (params: {
    title: string;
    findingId: string;
    ruleId?: string;
    targetEdgeId: string;
    proposedAction: RemediationActionType;
    proposedPermission: string;
    businessJustification: string;
  }) => Promise<ActionResult>;
  simulateRemediation: (remId: string) => Promise<ActionResult>;
  approveRemediation: (remId: string) => Promise<ActionResult>;
  applyRemediationSim: (remId: string) => Promise<ActionResult>;
  rollbackRemediation: (remId: string) => Promise<ActionResult>;
  importJsonBundle: (bundle: unknown) => Promise<ActionResult>;
  toggleConnectorSync: (connectorId: string) => void;
  appliedWizardConfig: WizardConfigState | null;
  applyWizardConfiguration: (config: WizardConfigState) => Promise<ActionResult>;

  // Onboarding & Guided Tour
  onboardingPersona: OnboardingPersonaId;
  setOnboardingPersona: (persona: OnboardingPersonaId, quiet?: boolean) => void;
  visitedPages: WorkspacePageId[];
  onboardingChecklist: OnboardingChecklistStep[];
  onboardingProgress: ReturnType<typeof computeOnboardingProgress>;
  toggleChecklistStepManual: (stepId: string) => void;
  guidedTourActive: boolean;
  guidedTourStage: number;
  startGuidedTour: (startStage?: number) => void;
  stopGuidedTour: () => void;
  setGuidedTourStage: (stage: number) => void;
  teamInvites: TeamInviteRecord[];
  inviteTeamMember: (email: string, role: TenantRole) => Promise<ActionResult>;
  toggleTeamInviteStatus: (inviteId: string) => void;
  removeTeamInvite: (inviteId: string) => void;

  // Capabilities Suite: Watchlist, Bulk Ownership, Alerts, Snapshots, Preferences
  activeCapabilitiesTab: CapabilitiesTabId;
  setActiveCapabilitiesTab: (tab: CapabilitiesTabId) => void;
  watchlistedNodeIds: string[];
  toggleWatchlistNode: (nodeId: string) => void;
  assignNodeOwner: (nodeIds: string[], ownerName: string) => ActionResult;
  alertRules: AlertRule[];
  alertNotifications: AlertNotification[];
  createAlertRule: (params: {
    name: string;
    metric: AlertRuleMetric;
    threshold: number;
    severity: AlertRule['severity'];
    channel: AlertRule['channel'];
  }) => ActionResult;
  toggleAlertRule: (ruleId: string) => void;
  deleteAlertRule: (ruleId: string) => void;
  acknowledgeAlert: (alertId: string) => void;
  resolveAlert: (alertId: string) => void;
  snapshots: WorkspaceSnapshotRecord[];
  captureSnapshot: (label: string) => void;
  deleteSnapshot: (snapshotId: string) => void;
  workspaceThemeAccent: WorkspaceThemeAccent;
  setWorkspaceThemeAccent: (accent: WorkspaceThemeAccent) => void;
  workspaceDensity: WorkspaceDensity;
  setWorkspaceDensity: (density: WorkspaceDensity) => void;
}

const WorkspaceContext = createContext<WorkspaceContextValue | null>(null);

function mergeTenantLists(
  primary: TenantWorkspace[],
  incoming: TenantWorkspace[],
): TenantWorkspace[] {
  const seen = new Set(primary.map((t) => t.id));
  const merged = [...primary];
  for (const tenant of incoming ?? []) {
    if (tenant && !seen.has(tenant.id)) {
      seen.add(tenant.id);
      merged.push(tenant);
    }
  }
  if (!merged.some((t) => t.id === NORTHSTAR_WORKSPACE.id)) {
    merged.unshift(NORTHSTAR_WORKSPACE);
  }
  return merged;
}

export const WorkspaceProvider: React.FC<{ children: React.ReactNode; initialPath?: string }> = ({
  children,
  initialPath,
}) => {
  const initialParams =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const initialInviteEmail = (initialParams?.get('invite') ?? '').trim().toLowerCase();
  const initialInviteToken = (initialParams?.get('inviteToken') ?? '').trim();
  const initialUrlTenantSlug = (initialParams?.get('tenant') ?? '').trim().toLowerCase();
  const initialBillingReturn = Boolean(initialParams?.get('billing'));
  const initialRoutePath =
    initialPath ?? (typeof window !== 'undefined' ? window.location.pathname : '/');
  const initialPathPage = pageFromPath(initialRoutePath);
  const initialAutostart =
    initialPathPage !== null ||
    initialParams?.get('autostart') === '1' ||
    Boolean(initialInviteEmail) ||
    initialBillingReturn;

  const storage = useMemo(() => browserStorage(), []);
  const initialPrefsRef = useRef<WorkspacePreferences | null>(null);
  if (!initialPrefsRef.current) {
    initialPrefsRef.current = readStoredJson(
      storage,
      STORAGE_KEYS.preferences,
      validatePreferences,
      DEFAULT_PREFERENCES,
    );
  }
  const initialPrefs = initialPrefsRef.current;

  const initialTenantsRef = useRef<TenantWorkspace[] | null>(null);
  if (!initialTenantsRef.current) {
    const storedTenants = readStoredJson(
      storage,
      STORAGE_KEYS.tenants,
      validateTenants,
      [],
    );
    const seen = new Set<string>([NORTHSTAR_WORKSPACE.id]);
    const mergedTenants: TenantWorkspace[] = [NORTHSTAR_WORKSPACE];
    for (const tenant of storedTenants) {
      if (!seen.has(tenant.id)) {
        seen.add(tenant.id);
        mergedTenants.push(tenant);
      }
    }
    initialTenantsRef.current = mergedTenants;
  }
  const initialTenants = initialTenantsRef.current;
  const sharedInviteTenant = initialUrlTenantSlug
    ? initialTenants.find(
        (t) =>
          t.slug.toLowerCase() === initialUrlTenantSlug ||
          t.id.toLowerCase() === initialUrlTenantSlug,
      )
    : undefined;
  const initialActiveTenantId =
    sharedInviteTenant?.id ??
    (initialPrefs.activeTenantId &&
    initialTenants.some((t) => t.id === initialPrefs.activeTenantId)
      ? initialPrefs.activeTenantId
      : NORTHSTAR_WORKSPACE.id);

  const initialSliceRef = useRef<PersistedTenantSlice | null>(null);
  if (!initialSliceRef.current) {
    const loadedSlice = readStoredJson<PersistedTenantSlice | null>(
      storage,
      tenantKey(STORAGE_KEYS.tenantSlice, initialActiveTenantId),
      (value) => validateTenantSlice(value),
      null,
    );
    initialSliceRef.current = loadedSlice ?? {};
  }
  const initialSlice = initialSliceRef.current;

  const [enteredWorkspace, setEnteredWorkspace] = useState<boolean>(initialAutostart);
  const [activePage, setActivePage] = useState<WorkspacePageId>(
    initialPathPage ?? (initialBillingReturn ? 'billing' : 'overview'),
  );
  const [selectedNodeId, setSelectedNodeId] = useState<string | null>(null);
  const [selectedFindingId, setSelectedFindingId] = useState<string | null>(null);
  const [selectedRuleId, setSelectedRuleId] = useState<string | null>(
    SEED_PATHSPEC_RULES[0].id,
  );
  const [selectedRemediationId, setSelectedRemediationId] = useState<string | null>(
    SEED_REMEDIATIONS[0].id,
  );

  const [analystOpen, setAnalystOpen] = useState(false);
  const [analystPrompt, setAnalystPrompt] = useState('');
  const [analystFocusNodeId, setAnalystFocusNodeId] = useState<string | null>(null);

  const [user, setUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [hydratingTenant, setHydratingTenant] = useState(false);
  const [apiReachable, setApiReachable] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [tenants, setTenants] = useState<TenantWorkspace[]>(initialTenants);
  const [activeTenantId, setActiveTenantId] = useState<string>(initialActiveTenantId);
  const [activeOperatorId, setActiveOperatorId] = useState<string>(() => {
    const saved = initialPrefs.operatorId;
    return saved && OPERATOR_PERSONAS.some((p) => p.id === saved)
      ? saved
      : OPERATOR_PERSONAS[0].id;
  });

  const [nodes, setNodes] = useState<GraphNode[]>(() => initialSlice.nodes ?? SEED_NODES);
  const [edges, setEdges] = useState<GraphEdge[]>(() => initialSlice.edges ?? SEED_EDGES);
  const [mitigatedEdgeIds, setMitigatedEdgeIds] = useState<string[]>(
    () => initialSlice.mitigatedEdgeIds ?? [],
  );
  const [rules, setRules] = useState<PathSpecRule[]>(
    () => initialSlice.rules ?? SEED_PATHSPEC_RULES,
  );
  const [scenarios, setScenarios] = useState<SimulationScenario[]>(
    () => initialSlice.scenarios ?? SEED_SCENARIOS,
  );
  const [remediations, setRemediations] = useState<RemediationPlan[]>(
    () => initialSlice.remediations ?? SEED_REMEDIATIONS,
  );
  const [integrations, setIntegrations] = useState<IntegrationConnector[]>(
    () => initialSlice.integrations ?? SEED_INTEGRATIONS,
  );
  const [appliedWizardConfig, setAppliedWizardConfig] =
    useState<WizardConfigState | null>(null);

  const [activeCapabilitiesTab, setActiveCapabilitiesTab] =
    useState<CapabilitiesTabId>('directory');

  const [onboardingPersona, setOnboardingPersonaState] =
    useState<OnboardingPersonaId>(() => {
      try {
        const saved = localStorage.getItem('threadglass_onboarding_persona');
        if (
          saved === 'sec_eng' ||
          saved === 'ciso' ||
          saved === 'auditor' ||
          saved === 'sre' ||
          saved === 'ai_gov'
        ) {
          return saved;
        }
      } catch {
        // ignore storage restrictions
      }
      return 'sec_eng';
    });

  const [visitedPages, setVisitedPages] = useState<WorkspacePageId[]>(() => {
    try {
      const raw = localStorage.getItem('threadglass_visited_pages');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return ['overview'];
  });

  const [manualChecklistIds, setManualChecklistIds] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('threadglass_manual_checklist');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [pendingInviteToken, setPendingInviteToken] = useState<string>(initialInviteToken);
  const [guidedTourActive, setGuidedTourActive] = useState(false);
  const [guidedTourStage, setGuidedTourStageState] = useState(1);

  const [teamInvites, setTeamInvites] = useState<TeamInviteRecord[]>(() => {
    try {
      const raw = localStorage.getItem('threadglass_team_invites');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  const [watchlistedNodeIds, setWatchlistedNodeIds] = useState<string[]>(
    () =>
      initialSlice.watchlistedNodeIds ?? [
        'nexus-reporting-agent',
        'prod-customer-ledger',
        'noah-former-sre',
      ],
  );

  const [alertRules, setAlertRules] = useState<AlertRule[]>(
    () => initialSlice.alertRules ?? DEFAULT_ALERT_RULES,
  );
  const [alertStatusMap, setAlertStatusMap] = useState<
    Record<string, 'open' | 'acknowledged' | 'resolved'>
  >(() => initialSlice.alertStatusMap ?? {});

  const [snapshots, setSnapshots] = useState<WorkspaceSnapshotRecord[]>(() => {
    if (initialSlice.snapshots) return initialSlice.snapshots;
    const baselineResults: Record<string, PathSpecExecutionResult> = {};
    for (const r of rules) {
      baselineResults[r.id] = evaluatePathSpecRule(r, nodes, edges, {
        mitigatedEdgeIds,
      });
    }
    return [
      captureWorkspaceSnapshot({
        label: 'Initial Baseline Posture',
        nodes,
        edges,
        findings: deriveFindingsFromGraph(nodes, edges, mitigatedEdgeIds),
        rules,
        latestResults: baselineResults,
        integrations,
        mitigatedEdgeIds,
      }),
    ];
  });

  const [workspaceThemeAccent, setWorkspaceThemeAccent] =
    useState<WorkspaceThemeAccent>(initialPrefs.themeAccent);
  const [workspaceDensity, setWorkspaceDensity] =
    useState<WorkspaceDensity>(initialPrefs.density);

  const seedArtifacts = useMemo(() => buildSeedEvidenceAndAudit(), []);
  const [evidence, setEvidence] = useState<EvidenceRecord[]>(
    () => initialSlice.evidence ?? seedArtifacts.evidence,
  );
  const [auditLogs, setAuditLogs] = useState<AuditEvent[]>(
    () => initialSlice.auditLogs ?? seedArtifacts.audit,
  );

  // Persist with quota recovery and surface failures instead of fire-and-forget:
  // writeStoredJsonWithRecovery retries after evicting the oldest threadglass_*
  // keys, and a still-failing write is reported instead of silently lost.
  function persistWithNotice(key: string, data: unknown, label: string): boolean {
    const persisted = writeStoredJsonWithRecovery(storage, key, data);
    if (!persisted) {
      console.warn(`threadglass: ${label} could not be saved to local storage.`);
      showToast('error', `${label} could not be saved. Local storage may be full.`);
    }
    return persisted;
  }

  // Shared device-level preferences and tenant registry.
  useEffect(() => {
    persistWithNotice(
      STORAGE_KEYS.preferences,
      {
        themeAccent: workspaceThemeAccent,
        density: workspaceDensity,
        operatorId: activeOperatorId,
        activeTenantId,
      } satisfies WorkspacePreferences,
      'Workspace preferences',
    );
  }, [
    storage,
    workspaceThemeAccent,
    workspaceDensity,
    activeOperatorId,
    activeTenantId,
  ]);

  useEffect(() => {
    persistWithNotice(STORAGE_KEYS.tenants, tenants, 'Workspace tenants');
  }, [storage, tenants]);

  // Each workspace keeps an isolated, validated persistence slice keyed by
  // tenant id so switching organizations never leaks graph or audit state.
  useEffect(() => {
    const slice: PersistedTenantSlice = {
      nodes,
      edges,
      rules,
      scenarios,
      remediations,
      integrations,
      mitigatedEdgeIds,
      alertRules,
      alertStatusMap,
      watchlistedNodeIds,
      snapshots: snapshots.slice(0, 100),
      evidence: evidence.slice(0, 300),
      auditLogs: auditLogs.slice(0, 300),
    };
    persistWithNotice(
      tenantKey(STORAGE_KEYS.tenantSlice, activeTenantId),
      slice,
      `Workspace slice for ${activeTenantId}`,
    );
  }, [
    storage,
    activeTenantId,
    nodes,
    edges,
    rules,
    scenarios,
    remediations,
    integrations,
    mitigatedEdgeIds,
    alertRules,
    alertStatusMap,
    watchlistedNodeIds,
    snapshots,
    evidence,
    auditLogs,
  ]);

  const initialInviteToastRef = useRef(false);
  useEffect(() => {
    if (initialInviteToastRef.current) return;
    initialInviteToastRef.current = true;
    if (!initialInviteEmail) return;
    if (!validateTeamInviteEmail(initialInviteEmail).valid) {
      showToast('error', 'The shared invitation link contains an invalid email address.');
      return;
    }
    const targetName = sharedInviteTenant?.name ?? 'the shared workspace';
    showToast(
      'info',
      `Invitation link for ${initialInviteEmail} opened ${targetName}. Sign in with that email account to accept.`,
    );
    // Shared-link notice should fire once per mounted provider.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const initialExecutions = useMemo(() => {
    const map: Record<string, PathSpecExecutionResult> = {};
    const list: PathSpecExecutionResult[] = [];
    for (const r of rules) {
      const res = evaluatePathSpecRule(r, nodes, edges, { mitigatedEdgeIds });
      map[r.id] = res;
      list.push(res);
    }
    return { map, list };
    // Initial evaluation only; live updates recalculate on every mutation.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const [latestResults, setLatestResults] = useState<
    Record<string, PathSpecExecutionResult>
  >(initialExecutions.map);
  const [executionHistory, setExecutionHistory] = useState<PathSpecExecutionResult[]>(
    initialExecutions.list,
  );

  const [toastMessage, setToastMessage] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const mountedRef = useRef(true);
  const importControllerRef = useRef<AbortController | null>(null);
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      importControllerRef.current?.abort();
    };
  }, []);

  const showToast = useCallback(
    (type: 'success' | 'error' | 'info', text: string) => {
      if (!mountedRef.current) return;
      setToastMessage({ type, text });
    },
    [],
  );

  const dismissToast = useCallback(() => setToastMessage(null), []);


  useEffect(() => {
    if (!toastMessage) return;
    const t = setTimeout(() => setToastMessage(null), 5000);
    return () => clearTimeout(t);
  }, [toastMessage]);

  const readSliceForTenant = useCallback(
    (tenantId: string): PersistedTenantSlice | null =>
      readStoredJson<PersistedTenantSlice | null>(
        storage,
        tenantKey(STORAGE_KEYS.tenantSlice, tenantId),
        (value) => validateTenantSlice(value),
        null,
      ),
    [storage],
  );

  const applyTenantSlice = useCallback((slice: PersistedTenantSlice | null) => {
    const s = slice ?? {};
    const nextNodes = s.nodes ?? SEED_NODES;
    const nextEdges = s.edges ?? SEED_EDGES;
    const nextRules = s.rules ?? SEED_PATHSPEC_RULES;
    const nextScenarios = s.scenarios ?? SEED_SCENARIOS;
    const nextRemediations = s.remediations ?? SEED_REMEDIATIONS;
    const nextIntegrations = s.integrations ?? SEED_INTEGRATIONS;
    const nextMitigated = s.mitigatedEdgeIds ?? [];
    const nextAlertRules = s.alertRules ?? DEFAULT_ALERT_RULES;
    const nextAlertStatuses = s.alertStatusMap ?? {};
    const nextWatchlist = s.watchlistedNodeIds ?? [
      'nexus-reporting-agent',
      'prod-customer-ledger',
      'noah-former-sre',
    ];
    const freshArtifacts = buildSeedEvidenceAndAudit();
    const nextEvidence = s.evidence ?? freshArtifacts.evidence;
    const nextAudit = s.auditLogs ?? freshArtifacts.audit;

    const nextResults: Record<string, PathSpecExecutionResult> = {};
    const nextHistory: PathSpecExecutionResult[] = [];
    for (const r of nextRules) {
      if (!r.enabled) continue;
      const res = evaluatePathSpecRule(r, nextNodes, nextEdges, {
        mitigatedEdgeIds: nextMitigated,
      });
      nextResults[r.id] = res;
      nextHistory.push(res);
    }
    const nextSnapshots =
      s.snapshots ??
      [
        captureWorkspaceSnapshot({
          label: 'Initial Baseline Posture',
          nodes: nextNodes,
          edges: nextEdges,
          findings: deriveFindingsFromGraph(nextNodes, nextEdges, nextMitigated),
          rules: nextRules,
          latestResults: nextResults,
          integrations: nextIntegrations,
          mitigatedEdgeIds: nextMitigated,
        }),
      ];

    setNodes(nextNodes);
    setEdges(nextEdges);
    setRules(nextRules);
    setScenarios(nextScenarios);
    setRemediations(nextRemediations);
    setIntegrations(nextIntegrations);
    setMitigatedEdgeIds(nextMitigated);
    setAlertRules(nextAlertRules);
    setAlertStatusMap(nextAlertStatuses);
    setWatchlistedNodeIds(nextWatchlist);
    setEvidence(nextEvidence);
    setAuditLogs(nextAudit);
    setSnapshots(nextSnapshots);
    setLatestResults(nextResults);
    setExecutionHistory(nextHistory);
    setAppliedWizardConfig(null);
    setSelectedNodeId(null);
    setSelectedFindingId(null);
    setSelectedRuleId(nextRules[0]?.id ?? null);
    setSelectedRemediationId(nextRemediations[0]?.id ?? null);
  }, []);

  const activeTenant = useMemo(
    () => tenants.find((t) => t.id === activeTenantId) ?? tenants[0] ?? NORTHSTAR_WORKSPACE,
    [tenants, activeTenantId],
  );

  const activeOperator = useMemo(
    () =>
      OPERATOR_PERSONAS.find((p) => p.id === activeOperatorId) ??
      OPERATOR_PERSONAS[0],
    [activeOperatorId],
  );

  const findings = useMemo(
    () => deriveFindingsFromGraph(nodes, edges, mitigatedEdgeIds),
    [nodes, edges, mitigatedEdgeIds],
  );

  const activeTenantIdRef = useRef(activeTenantId);
  activeTenantIdRef.current = activeTenantId;
  const liveStateRef = useRef({
    nodes,
    edges,
    rules,
    scenarios,
    remediations,
    mitigatedEdgeIds,
    latestResults,
  });
  liveStateRef.current = {
    nodes,
    edges,
    rules,
    scenarios,
    remediations,
    mitigatedEdgeIds,
    latestResults,
  };

  const visibleTeamInvites = useMemo(
    () =>
      teamInvites.filter(
        (invite) => !invite.tenantId || invite.tenantId === activeTenant.id,
      ),
    [teamInvites, activeTenant.id],
  );

  const hydrateTenantFromCloud = useCallback(
    async (tenantId: string) => {
      if (
        !user ||
        tenantId === NORTHSTAR_WORKSPACE.id ||
        tenantId.startsWith('local-') ||
        tenantId.startsWith('wiz-')
      ) {
        return;
      }
      setHydratingTenant(true);
      try {
        const cloud = await loadTenantCloudWorkspace(tenantId);
        if (activeTenantIdRef.current !== tenantId) return;
        const live = liveStateRef.current;
        // Cloud records supersede same-id local/seed records so edits saved by
        // this user or a teammate are restored instead of shadowed by seeds.
        const cloudRuleIds = new Set(cloud.rules.map((r) => r.id));
        const cloudSimIds = new Set(cloud.simulations.map((s) => s.id));
        const cloudRemIds = new Set(cloud.remediations.map((r) => r.id));
        if (
          cloud.rules.length === 0 &&
          cloud.simulations.length === 0 &&
          cloud.remediations.length === 0 &&
          cloud.evidence.length === 0 &&
          cloud.auditLogs.length === 0
        ) {
          return;
        }
        if (cloud.rules.length > 0) {
          const nextLatest = { ...live.latestResults };
          const newRuns: PathSpecExecutionResult[] = [];
          for (const rule of cloud.rules) {
            if (!rule.enabled) continue;
            const res = evaluatePathSpecRule(rule, live.nodes, live.edges, {
              mitigatedEdgeIds: live.mitigatedEdgeIds,
            });
            nextLatest[rule.id] = res;
            newRuns.push(res);
          }
          setRules([...cloud.rules, ...live.rules.filter((r) => !cloudRuleIds.has(r.id))]);
          setLatestResults(nextLatest);
          if (newRuns.length > 0) {
            setExecutionHistory((prev) => [...newRuns, ...prev].slice(0, 60));
          }
        }
        if (cloud.simulations.length > 0) {
          setScenarios((prev) => [
            ...cloud.simulations,
            ...prev.filter((s) => !cloudSimIds.has(s.id)),
          ]);
        }
        if (cloud.remediations.length > 0) {
          setRemediations((prev) => [
            ...cloud.remediations,
            ...prev.filter((r) => !cloudRemIds.has(r.id)),
          ]);
        }
        // For cloud tenants the server-side hash chain is authoritative: replace
        // the local vault arrays so verifyEvidenceChain/verifyAuditChain run
        // against one continuous chain instead of an interleaved local chain.
        if (cloud.evidence.length > 0) {
          const seen = new Set<string>();
          setEvidence(
            cloud.evidence
              .filter((record) => {
                if (seen.has(record.id)) return false;
                seen.add(record.id);
                return true;
              })
              .slice(0, 300),
          );
        }
        if (cloud.auditLogs.length > 0) {
          const seen = new Set<string>();
          setAuditLogs(
            cloud.auditLogs
              .filter((record) => {
                if (seen.has(record.id)) return false;
                seen.add(record.id);
                return true;
              })
              .slice(0, 300),
          );
        }
        showToast(
          'info',
          `Hydrated ${cloud.rules.length} rule(s), ${cloud.simulations.length} scenario(s), ${cloud.remediations.length} remediation record(s), ${cloud.evidence.length} evidence and ${cloud.auditLogs.length} audit record(s) from cloud storage.`,
        );
      } catch (err) {
        console.warn('Cloud workspace hydration skipped:', err);
      } finally {
        // Only the request for the currently active tenant may clear the
        // progress bar; a stale response must not hide a newer hydration.
        if (mountedRef.current && activeTenantIdRef.current === tenantId) {
          setHydratingTenant(false);
        }
      }
    },
    [user, showToast],
  );

  useEffect(() => {
    if (!user) return;
    void hydrateTenantFromCloud(activeTenantId);
  }, [user, activeTenantId, hydrateTenantFromCloud]);

  // Session auth + workspace API boot check
  useEffect(() => {
    testConnection().then((reachable) => {
      if (mountedRef.current) setApiReachable(reachable);
    });
    const unsub = onAuthStateChanged(async (fbUser) => {
      setUser(fbUser);
      setAuthLoading(false);
      if (fbUser) {
        try {
          const existing = await loadUserTenants(fbUser.uid);
          if (!mountedRef.current) return;
          if (existing.length > 0) {
            // If the active tenant is not accessible to this account
            // (account switch / expired session), move to a valid cloud
            // workspace or the local demo instead of showing stale data.
            const activeId = activeTenantIdRef.current;
            if (isCloudTenantId(activeId) && !existing.some((t) => t.id === activeId)) {
              const fallback = existing[0]?.id ?? NORTHSTAR_WORKSPACE.id;
              setActiveTenantId(fallback);
              applyTenantSlice(readSliceForTenant(fallback));
            }
            // Preserve locally created workspaces instead of replacing them.
            setTenants((prev) => mergeTenantLists(prev, existing));
          } else {
            const provisioned = await bootstrapUserAndDefaultTenant(
              fbUser,
              'Northstar Cloud Workspace',
            );
            if (!mountedRef.current) return;
            if (provisioned) {
              setTenants((prev) => mergeTenantLists(prev, [provisioned]));
            }
          }
        } catch (err) {
          console.error('Tenant cloud sync skipped:', err);
        }
      }
    });
    return () => unsub();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Deep link `/?signin=1` (used by the error boundary / session expiry) opens
  // the sign-in dialog and removes the flag from the address bar.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('signin') === '1') {
        setAuthModalOpen(true);
        url.searchParams.delete('signin');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // ignore malformed URLs
    }
  }, []);

  // When an API call reports an expired/revoked session, clear local auth state
  // (handled by authClient) and invite the user to sign in again.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onAuthExpired = () => {
      // Shared-device safety: drop cached cloud tenant data so the next
      // account cannot see the previous user's workspace.
      setTenants((prev) => {
        for (const tenant of prev) {
          if (isCloudTenantId(tenant.id)) {
            try {
              storage?.removeItem(tenantKey(STORAGE_KEYS.tenantSlice, tenant.id));
            } catch {
              // ignore storage restrictions
            }
          }
        }
        const retained = prev.filter((tenant) => !isCloudTenantId(tenant.id));
        return retained.some((tenant) => tenant.id === NORTHSTAR_WORKSPACE.id)
          ? retained
          : [NORTHSTAR_WORKSPACE, ...retained];
      });
      setActiveTenantId(NORTHSTAR_WORKSPACE.id);
      applyTenantSlice(readSliceForTenant(NORTHSTAR_WORKSPACE.id));
      setAuthModalOpen(true);
      showToast('info', 'Your session ended. Sign in again to continue.');
    };
    window.addEventListener('tg:auth-expired', onAuthExpired as EventListener);
    return () => window.removeEventListener('tg:auth-expired', onAuthExpired as EventListener);
  }, [showToast, applyTenantSlice, readSliceForTenant]);

  // Email verification link: /?verifyEmail=<token>
  useEffect(() => {
    if (typeof window === 'undefined') return;
    let token = '';
    try {
      const url = new URL(window.location.href);
      const raw = url.searchParams.get('verifyEmail');
      if (raw && /^[a-f0-9]{16,128}$/i.test(raw)) token = raw;
      if (raw) {
        url.searchParams.delete('verifyEmail');
        window.history.replaceState({}, '', url.toString());
      }
    } catch {
      // ignore malformed URLs
    }
    if (!token) return;
    let cancelled = false;
    void (async () => {
      try {
        const result = await verifyEmailToken(token);
        if (cancelled) return;
        if (result.verified) {
          showToast('success', 'Email verified. Your account is fully activated.');
          await refreshAuthUser();
        }
      } catch (err) {
        if (!cancelled) {
          showToast(
            'error',
            friendlyErrorMessage(err, 'This verification link is invalid or has expired.'),
          );
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [showToast]);

  // Password reset link: /?resetToken=<token> (raw token may start with any hex)
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      const url = new URL(window.location.href);
      if (url.searchParams.get('resetToken')) {
        setAuthModalOpen(true);
      }
    } catch {
      // ignore malformed URLs
    }
  }, []);

  const appendLocalAuditAndEvidence = useCallback(
    (
      action: string,
      targetType: string,
      targetId: string,
      details: string,
      category: EvidenceRecord['category'] = 'remediation',
    ) => {
      const now = new Date().toISOString();
      const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
      setAuditLogs((prev) => {
        const lastHash = prev[0]?.hash ?? 'GENESIS';
        const baseAudit = {
          id: `audit-${suffix}`,
          actor: activeOperator.name,
          role: activeOperator.role,
          action,
          targetType,
          targetId,
          timestamp: now,
          details,
        };
        const chainPayload = auditChainPayload(
          baseAudit as unknown as Record<string, unknown>,
        );
        const nextHash = computeTamperEvidentHash(chainPayload, lastHash);
        const event: AuditEvent = {
          ...baseAudit,
          hash: nextHash,
          prevHash: lastHash,
          chainPayload,
        };
        return [event, ...prev].slice(0, 300);
      });

      setEvidence((prev) => {
        const lastHash = prev[0]?.hash ?? 'GENESIS';
        const baseEvidence = {
          id: `ev-${suffix}`,
          category,
          sourceSystem: 'THREADGLASS Engine',
          sourceObjectId: targetId,
          snapshotId: activeTenant.snapshotId,
          collectedAt: now,
          observedAt: now,
          normalizationVersion: 'norm.v2.4',
          redactionStatus: 'clean' as const,
          confidence: 'simulated' as const,
          summary: details,
          relatedEntityId: targetId,
        };
        const chainPayload = evidenceChainPayload(
          baseEvidence as unknown as Record<string, unknown>,
        );
        const nextHash = computeTamperEvidentHash(chainPayload, lastHash);
        const rec: EvidenceRecord = {
          ...baseEvidence,
          hash: nextHash,
          prevHash: lastHash,
          chainPayload,
        };
        return [rec, ...prev].slice(0, 300);
      });

      if (user && isCloudTenantId(activeTenant.id)) {
        appendAuditAndEvidenceToCloud(
          activeTenant.id,
          user.uid,
          activeOperator.role,
          action,
          targetType,
          targetId,
          details,
          category,
        ).catch(console.error);
      }
    },
    [activeOperator, activeTenant, user],
  );

  const hasPermission = useCallback(
    (perm: WorkspacePermission) => canPerformAction(activeOperator.role, perm),
    [activeOperator.role],
  );

  const recordPageVisit = useCallback((page: WorkspacePageId) => {
    setVisitedPages((prev) => {
      if (prev.includes(page)) return prev;
      const next = [...prev, page];
      try {
        localStorage.setItem('threadglass_visited_pages', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const syncBrowserPath = useCallback((path: string, mode: 'push' | 'replace' = 'push') => {
    if (typeof window === 'undefined') return;
    try {
      const current = new URL(window.location.href);
      const target = new URL(path, window.location.origin);
      // Preserve only query parameters that are still actionable: invite
      // tokens/email and tenant selection always; Paystack return params only
      // while on the billing route (otherwise they follow the user forever and
      // can re-trigger verification on remount).
      const preserved = new URLSearchParams();
      for (const key of ['inviteToken', 'invite', 'tenant']) {
        const value = current.searchParams.get(key);
        if (value) preserved.set(key, value);
      }
      if (target.pathname.startsWith('/app/billing')) {
        for (const key of ['billing', 'reference']) {
          const value = current.searchParams.get(key);
          if (value) preserved.set(key, value);
        }
      }
      target.search = preserved.toString();
      if (target.pathname + target.search === current.pathname + current.search) return;
      const state = { path: target.pathname };
      if (mode === 'replace') window.history.replaceState(state, '', target.toString());
      else window.history.pushState(state, '', target.toString());
    } catch {
      // History API unavailable — in-app navigation still works.
    }
  }, []);

  const enterWorkspace = useCallback(
    (page: WorkspacePageId = 'overview') => {
      setActivePage(page);
      setEnteredWorkspace(true);
      recordPageVisit(page);
      syncBrowserPath(pathForPage(page));
    },
    [recordPageVisit, syncBrowserPath],
  );

  const exitToLanding = useCallback(() => {
    setEnteredWorkspace(false);
    syncBrowserPath('/');
  }, [syncBrowserPath]);

  const navigate = useCallback(
    (page: WorkspacePageId, opts?: NavigationOptions) => {
      if (opts?.focusNodeId !== undefined) setSelectedNodeId(opts.focusNodeId);
      if (opts?.findingId !== undefined) setSelectedFindingId(opts.findingId);
      if (opts?.ruleId !== undefined) setSelectedRuleId(opts.ruleId);
      if (opts?.remediationId !== undefined)
        setSelectedRemediationId(opts.remediationId);
      if (opts?.capTab !== undefined) setActiveCapabilitiesTab(opts.capTab);
      setActivePage(page);
      setEnteredWorkspace(true);
      recordPageVisit(page);
      syncBrowserPath(pathForPage(page), opts?.replace === true ? 'replace' : 'push');
      // Restore scroll position on page change so long views do not carry the
      // previous page's offset into a shorter view.
      if (typeof window !== 'undefined') {
        window.requestAnimationFrame(() => window.scrollTo({ top: 0 }));
      }
    },
    [recordPageVisit, syncBrowserPath],
  );

  // Browser back/forward + direct deep-link handling for /app/<page>.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    if (enteredWorkspace && pageFromPath(window.location.pathname) === null) {
      syncBrowserPath(pathForPage(activePage), 'replace');
    }
    const onPopState = () => {
      const page = pageFromPath(window.location.pathname);
      if (page) {
        setActivePage(page);
        setEnteredWorkspace(true);
        recordPageVisit(page);
      } else {
        setEnteredWorkspace(false);
      }
    };
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
    // Only re-bind on route-sync identity changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [syncBrowserPath, recordPageVisit]);

  const openAnalystWithPrompt = useCallback(
    (prompt: string, focusNodeId?: string) => {
      setAnalystPrompt(prompt);
      setAnalystFocusNodeId(focusNodeId ?? null);
      setAnalystOpen(true);
    },
    [],
  );

  const signInBusyRef = useRef(false);
  const signOutBusyRef = useRef(false);

  const handleSignIn = useCallback(async () => {
    setAuthModalOpen(true);
  }, []);

  const closeAuthModal = useCallback(() => {
    setAuthModalOpen(false);
  }, []);

  const submitAuth = useCallback(
    async (params: {
      mode: 'signin' | 'signup';
      email: string;
      password: string;
      displayName?: string;
    }): Promise<ActionResult> => {
      if (signInBusyRef.current) {
        return { ok: false, message: 'A sign-in request is already in progress.' };
      }
      signInBusyRef.current = true;
      try {
        const signed =
          params.mode === 'signup'
            ? await signUpWithEmail(params.email, params.password, params.displayName)
            : await signInWithEmail(params.email, params.password);
        setAuthModalOpen(false);
        showToast('success', `Signed in as ${signed.displayName || signed.email}`);
        return { ok: true, message: `Signed in as ${signed.email}` };
      } catch (err) {
        const message = friendlyErrorMessage(err, 'Sign-in could not complete.');
        return { ok: false, message };
      } finally {
        signInBusyRef.current = false;
      }
    },
    [showToast],
  );

  const handleSignOut = useCallback(async () => {
    if (signOutBusyRef.current) return;
    signOutBusyRef.current = true;
    try {
      await signOutUser();
      showToast('info', 'Signed out. Active view uses the local demo workspace.');
    } catch (err) {
      showToast('error', friendlyErrorMessage(err, 'Sign-out could not complete.'));
    } finally {
      // Always purge cached cloud tenant slices (shared-device safety), even if
      // the logout network call failed; keep local workspaces for offline use.
      setTenants((prev) => {
        for (const tenant of prev) {
          if (isCloudTenantId(tenant.id)) {
            try {
              storage?.removeItem(tenantKey(STORAGE_KEYS.tenantSlice, tenant.id));
            } catch {
              // ignore storage restrictions
            }
          }
        }
        const retained = prev.filter((tenant) => !isCloudTenantId(tenant.id));
        return retained.some((tenant) => tenant.id === NORTHSTAR_WORKSPACE.id)
          ? retained
          : [NORTHSTAR_WORKSPACE, ...retained];
      });
      setActiveTenantId(NORTHSTAR_WORKSPACE.id);
      applyTenantSlice(readSliceForTenant(NORTHSTAR_WORKSPACE.id));
      signOutBusyRef.current = false;
    }
  }, [showToast, applyTenantSlice, readSliceForTenant]);

  const resendVerificationEmail = useCallback(async (): Promise<ActionResult> => {
    try {
      const result = await sendVerificationEmail();
      if (result.verified) {
        await refreshAuthUser();
        return { ok: true, message: 'Your email is already verified.' };
      }
      if (result.sent) {
        return { ok: true, message: 'Verification email sent. Check your inbox.' };
      }
      return { ok: false, message: result.message ?? 'Email delivery is not configured on this deployment.' };
    } catch (err) {
      return { ok: false, message: friendlyErrorMessage(err, 'Could not send verification email.') };
    }
  }, []);

  const syncTenantPlan = useCallback(
    (plan: TenantWorkspace['plan']) => {
      setTenants((prev) => {
        const current = prev.find((tenant) => tenant.id === activeTenantId);
        if (!current || current.plan === plan) return prev;
        return prev.map((tenant) =>
          tenant.id === activeTenantId ? { ...tenant, plan } : tenant,
        );
      });
    },
    [activeTenantId],
  );

  const switchTenant = useCallback(
    (tenantId: string) => {
      if (tenantId === activeTenantId) return;
      if (!tenants.some((t) => t.id === tenantId)) {
        showToast('error', 'That workspace is not available in this session.');
        return;
      }
      // Persist the outgoing tenant synchronously before swapping state so a
      // rapid switch never loses the latest in-memory slice.
      persistWithNotice(
        tenantKey(STORAGE_KEYS.tenantSlice, activeTenantId),
        {
          nodes,
          edges,
          rules,
          scenarios,
          remediations,
          integrations,
          mitigatedEdgeIds,
          alertRules,
          alertStatusMap,
          watchlistedNodeIds,
          snapshots: snapshots.slice(0, 100),
          evidence: evidence.slice(0, 300),
          auditLogs: auditLogs.slice(0, 300),
        } satisfies PersistedTenantSlice,
        `Workspace slice for ${activeTenantId}`,
      );
      const target = tenants.find((t) => t.id === tenantId);
      setActiveTenantId(tenantId);
      applyTenantSlice(readSliceForTenant(tenantId));
      showToast('info', `Switched to workspace "${target?.name ?? tenantId}".`);
    },
    [
      activeTenantId,
      tenants,
      storage,
      nodes,
      edges,
      rules,
      scenarios,
      remediations,
      integrations,
      mitigatedEdgeIds,
      alertRules,
      alertStatusMap,
      watchlistedNodeIds,
      snapshots,
      evidence,
      auditLogs,
      applyTenantSlice,
      readSliceForTenant,
      showToast,
    ],
  );

  useEffect(() => {
    if (!user || !pendingInviteToken) return;
    let cancelled = false;
    // The token/URL are cleared only after success or a terminal failure.
    // Recoverable failures (wrong email, auth required, network/5xx) keep the
    // invite so the user can switch accounts and retry without the link.
    let clearToken = true;
    const TERMINAL_INVITE_CODES = new Set([
      'invite_not_found',
      'invite_expired',
      'invite_not_pending',
    ]);
    void (async () => {
      try {
        const result = await acceptInviteToken(pendingInviteToken);
        if (cancelled) return;
        const existing = await loadUserTenants(user.uid);
        if (cancelled) return;
        setTenants((prev) => mergeTenantLists(prev, existing.length ? existing : result.tenant ? [result.tenant] : []));
        const targetId = result.tenantId;
        if (targetId) {
          setActiveTenantId(targetId);
          applyTenantSlice(readSliceForTenant(targetId));
        }
        showToast('success', `Invitation accepted. Joined "${result.tenant?.name ?? targetId}" as ${result.role}.`);
        const joinedRole = result.role as TenantRole | undefined;
        if (isTenantRole(joinedRole)) {
          const personaMatch = ONBOARDING_ROLE_PROFILES.find(
            (p) => p.mappedTenantRole === joinedRole,
          );
          const currentPersona = ONBOARDING_ROLE_PROFILES.find((p) => p.id === onboardingPersona);
          if (
            personaMatch &&
            (!currentPersona || currentPersona.mappedTenantRole !== joinedRole)
          ) {
            setOnboardingPersona(personaMatch.id);
          }
        }
      } catch (err) {
        const code = (err as { code?: string } | null)?.code;
        if (code && !TERMINAL_INVITE_CODES.has(code)) clearToken = false;
        if (!cancelled) {
          showToast('error', friendlyErrorMessage(err, 'Invitation could not be accepted.'));
        }
      } finally {
        if (!cancelled && clearToken) {
          setPendingInviteToken('');
          try {
            const url = new URL(window.location.href);
            url.searchParams.delete('inviteToken');
            window.history.replaceState({}, '', url.toString());
          } catch {
            // ignore history restrictions
          }
        }
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user, pendingInviteToken, applyTenantSlice, readSliceForTenant, showToast]);

  const createOrganization = useCallback(
    async (name: string, plan: TenantWorkspace['plan']): Promise<ActionResult> => {
      const trimmed = name.trim();
      if (trimmed.length < 2) {
        return { ok: false, message: 'Organization name must be at least 2 characters.' };
      }
      if (!user) {
        const localEntitlements = getPlanEntitlements('foundation');
        const localTenant: TenantWorkspace = {
          id: `local-${Date.now().toString(36)}`,
          name: trimmed,
          slug: slugifyOrganization(trimmed) || `workspace-${Date.now().toString(36)}`,
          plan: 'foundation',
          isDemo: true,
          retentionDays: 365,
          aiEnabled: localEntitlements.aiAnalyst,
          lastSyncAt: new Date().toISOString(),
          snapshotId: `snap-${Date.now().toString(36)}`,
        };
        setTenants((prev) => mergeTenantLists(prev, [localTenant]));
        setActiveTenantId(localTenant.id);
        applyTenantSlice(null);
        showToast('info', `Created local workspace "${trimmed}" (sign in to sync to the cloud).`);
        return { ok: true, message: 'Created local workspace.' };
      }
      try {
        const created = await createCustomTenant(user, trimmed, plan);
        if (!created) {
          return { ok: false, message: 'Cloud workspace service unavailable.' };
        }
        setTenants((prev) => mergeTenantLists(prev, [created]));
        setActiveTenantId(created.id);
        applyTenantSlice(null);
        showToast('success', `Provisioned cloud workspace "${trimmed}".`);
        return { ok: true, message: 'Workspace provisioned in cloud storage.' };
      } catch (err) {
        const msg = friendlyErrorMessage(err, 'Cloud workspace provisioning could not complete.');
        showToast('error', msg);
        return { ok: false, message: msg };
      }
    },
    [user, showToast, applyTenantSlice],
  );

  const updateTenantSettings = useCallback(
    async (
      updates: Partial<
        Pick<TenantWorkspace, 'name' | 'plan' | 'retentionDays' | 'aiEnabled'>
      >,
    ) => {
      if (!hasPermission('manage_members')) {
        const msg = `Role "${activeOperator.role}" cannot change workspace settings. Requires Owner or CISO.`;
        showToast('error', msg);
        return;
      }
      if (
        updates.plan &&
        updates.plan !== activeTenant.plan &&
        user &&
        isCloudTenantId(activeTenant.id)
      ) {
        showToast(
          'error',
          'Plan changes are managed from Billing & Plan with Paystack.',
        );
        return;
      }
      const planEntitlements = getPlanEntitlements(activeTenant.plan);
      if (
        updates.retentionDays !== undefined &&
        updates.retentionDays > planEntitlements.maxRetentionDays
      ) {
        const msg = `${planEntitlements.label} allows evidence retention up to ${planEntitlements.maxRetentionDays} days.`;
        showToast('error', msg);
        return;
      }
      if (updates.aiEnabled === true && !planEntitlements.aiAnalyst) {
        const msg = `AI Security Analyst is available on Professional and Enterprise plans. This workspace is on ${planEntitlements.label}.`;
        showToast('error', msg);
        return;
      }
      const previousTenant = activeTenant;
      setTenants((prev) =>
        prev.map((t) => (t.id === activeTenant.id ? { ...t, ...updates } : t)),
      );
      try {
        if (user && isCloudTenantId(activeTenant.id)) {
          await updateTenantSettingsInCloud(activeTenant.id, updates);
        }
      } catch (err) {
        // Server rejected the change (role, plan cap, connectivity): roll the
        // optimistic local edit back so UI gates never drift from the server.
        setTenants((prev) =>
          prev.map((t) => (t.id === previousTenant.id ? previousTenant : t)),
        );
        const msg = friendlyErrorMessage(err, 'Workspace settings could not be saved to the cloud.');
        showToast('error', msg);
        appendLocalAuditAndEvidence(
          'tenant.settings.failed',
          'tenant',
          activeTenant.id,
          `Cloud save failed for workspace configuration (${Object.keys(updates).join(', ')}).`,
        );
        return;
      }
      appendLocalAuditAndEvidence(
        'tenant.settings.updated',
        'tenant',
        activeTenant.id,
        `Updated workspace configuration (${Object.keys(updates).join(', ')}).`,
      );
      showToast('success', 'Workspace settings saved.');
    },
    [activeTenant.id, user, appendLocalAuditAndEvidence, showToast, hasPermission, activeOperator.role],
  );

  const reEvaluateAllWithMitigations = useCallback(
    (ruleList: PathSpecRule[], nextMitigatedIds: string[]) => {
      const nextLatest: Record<string, PathSpecExecutionResult> = {};
      const newRuns: PathSpecExecutionResult[] = [];
      for (const r of ruleList) {
        if (!r.enabled) continue;
        const res = evaluatePathSpecRule(r, nodes, edges, {
          mitigatedEdgeIds: nextMitigatedIds,
        });
        nextLatest[r.id] = res;
        newRuns.push(res);
      }
      setLatestResults((prev) => ({ ...prev, ...nextLatest }));
      setExecutionHistory((prev) => [...newRuns, ...prev].slice(0, 60));
      return newRuns;
    },
    [nodes, edges],
  );

  const toggleMitigatedEdge = useCallback(
    (edgeId: string) => {
      if (!hasPermission('run_simulation')) {
        showToast(
          'error',
          `Role "${activeOperator.role}" cannot toggle counterfactual mitigations. Switch to Analyst, Engineer, CISO, or Owner.`,
        );
        return;
      }
      const next = mitigatedEdgeIds.includes(edgeId)
        ? mitigatedEdgeIds.filter((id) => id !== edgeId)
        : [...mitigatedEdgeIds, edgeId];
      setMitigatedEdgeIds(next);
      reEvaluateAllWithMitigations(rules, next);
    },
    [
      mitigatedEdgeIds,
      rules,
      reEvaluateAllWithMitigations,
      hasPermission,
      activeOperator.role,
      showToast,
    ],
  );

  const applyMitigationSet = useCallback(
    (edgeIds: string[]) => {
      if (!hasPermission('run_simulation')) {
        showToast(
          'error',
          `Role "${activeOperator.role}" cannot apply counterfactual mitigation sets.`,
        );
        return;
      }
      const validIds = new Set(edges.map((e) => e.id));
      const next = Array.from(
        new Set((edgeIds ?? []).filter((id) => validIds.has(id))),
      );
      setMitigatedEdgeIds(next);
      reEvaluateAllWithMitigations(rules, next);
      showToast(
        'info',
        `Restored ${next.length} counterfactual mitigation(s) from saved scenario.`,
      );
    },
    [
      edges,
      rules,
      reEvaluateAllWithMitigations,
      hasPermission,
      activeOperator.role,
      showToast,
    ],
  );

  const resetMitigations = useCallback(() => {
    if (!hasPermission('run_simulation')) {
      showToast(
        'error',
        `Role "${activeOperator.role}" cannot reset counterfactual mitigations.`,
      );
      return;
    }
    setMitigatedEdgeIds([]);
    reEvaluateAllWithMitigations(rules, []);
    showToast('info', 'Reset counterfactual mitigations to baseline graph.');
  }, [
    rules,
    reEvaluateAllWithMitigations,
    hasPermission,
    activeOperator.role,
    showToast,
  ]);

  const runPathSpecRule = useCallback(
    (ruleId: string, customMitigatedIds?: string[]) => {
      if (!hasPermission('run_simulation')) {
        showToast(
          'error',
          `Role "${activeOperator.role}" cannot execute PathSpec evaluations.`,
        );
        return null;
      }
      const rule = rules.find((r) => r.id === ruleId);
      if (!rule) return null;
      if (!rule.enabled) {
        showToast('info', `Rule "${rule.name}" is disabled; enable it before evaluation.`);
        return null;
      }
      const res = evaluatePathSpecRule(rule, nodes, edges, {
        mitigatedEdgeIds: customMitigatedIds ?? mitigatedEdgeIds,
      });
      setLatestResults((prev) => ({ ...prev, [rule.id]: res }));
      setExecutionHistory((prev) => [res, ...prev].slice(0, 60));
      appendLocalAuditAndEvidence(
        'pathspec.rule.executed',
        'pathspec_rule',
        rule.id,
        `Executed "${rule.name}": ${res.outcome} (${res.pathsFound.length} path(s)).`,
        'pathspec_run',
      );
      return res;
    },
    [
      rules,
      nodes,
      edges,
      mitigatedEdgeIds,
      appendLocalAuditAndEvidence,
      hasPermission,
      activeOperator.role,
      showToast,
    ],
  );

  const runAllPathSpecRules = useCallback(() => {
    if (!hasPermission('run_simulation')) {
      showToast(
        'error',
        `Role "${activeOperator.role}" cannot execute the PathSpec suite.`,
      );
      return [];
    }
    const results = reEvaluateAllWithMitigations(rules, mitigatedEdgeIds);
    appendLocalAuditAndEvidence(
      'pathspec.suite.executed',
      'pathspec_suite',
      activeTenant.id,
      `Executed ${results.length} PathSpec tests (${results.filter((r) => r.outcome === 'PASS').length} PASS, ${results.filter((r) => r.outcome === 'FAIL').length} FAIL).`,
      'pathspec_run',
    );
    showToast(
      'info',
      `PathSpec suite completed: ${results.filter((r) => r.outcome === 'PASS').length}/${results.length} passed.`,
    );
    return results;
  }, [
    rules,
    mitigatedEdgeIds,
    reEvaluateAllWithMitigations,
    appendLocalAuditAndEvidence,
    activeTenant.id,
    showToast,
    hasPermission,
    activeOperator.role,
  ]);

  const upsertPathSpecRule = useCallback(
    async (yamlText: string): Promise<ActionResult> => {
      if (!hasPermission('author_pathspec')) {
        const denied = `Role "${activeOperator.role}" is read-only for PathSpec authoring.`;
        showToast('error', denied);
        return { ok: false, message: denied };
      }
      const validation = parseAndValidatePathSpecYaml(yamlText);
      if (!validation.valid || !validation.rule) {
        const invalid = friendlyErrorMessage(validation.errors.join(' | ') || '', 'PathSpec YAML could not be validated.');
        showToast('error', invalid);
        return { ok: false, message: invalid };
      }
      const parsedRule = validation.rule;
      const ruleLimit = getPlanEntitlements(activeTenant.plan).maxPathSpecRules;
      const isExistingRule = rules.some((r) => r.id === parsedRule.id);
      if (!isExistingRule && rules.length >= ruleLimit) {
        const msg = `${getPlanEntitlements(activeTenant.plan).label} allows ${ruleLimit} PathSpec invariants. Upgrade to add more.`;
        showToast('error', msg);
        return { ok: false, message: msg };
      }
      const evalRes = evaluatePathSpecRule(parsedRule, nodes, edges, {
        mitigatedEdgeIds,
      });
      setRules((prev) => {
        const exists = prev.some((r) => r.id === parsedRule.id);
        return exists
          ? prev.map((r) => (r.id === parsedRule.id ? parsedRule : r))
          : [parsedRule, ...prev];
      });
      setSelectedRuleId(parsedRule.id);
      setLatestResults((prev) => ({ ...prev, [parsedRule.id]: evalRes }));
      setExecutionHistory((prev) => [evalRes, ...prev].slice(0, 60));

      try {
        if (user && isCloudTenantId(activeTenant.id)) {
          await savePathSpecRuleToCloud(
            activeTenant.id,
            user.uid,
            parsedRule,
            evalRes.outcome,
          );
        }
      } catch (err) {
        const msg = friendlyErrorMessage(err, 'PathSpec rule could not be saved to the cloud.');
        showToast('error', msg);
        appendLocalAuditAndEvidence(
          'pathspec.rule.cloud_failed',
          'pathspec_rule',
          parsedRule.id,
          `Cloud save failed for PathSpec invariant "${parsedRule.name}".`,
          'pathspec_run',
        );
        return { ok: false, message: msg };
      }

      appendLocalAuditAndEvidence(
        'pathspec.rule.saved',
        'pathspec_rule',
        parsedRule.id,
        `Saved PathSpec invariant "${parsedRule.name}" (outcome: ${evalRes.outcome}).`,
        'pathspec_run',
      );
      showToast('success', `Saved & evaluated "${parsedRule.id}" (${evalRes.outcome}).`);
      return { ok: true, message: `Rule evaluated: ${evalRes.outcome}` };
    },
    [
      hasPermission,
      activeOperator.role,
      nodes,
      edges,
      mitigatedEdgeIds,
      user,
      activeTenant.id,
      activeTenant.plan,
      rules,
      appendLocalAuditAndEvidence,
      showToast,
    ],
  );

  const saveScenario = useCallback(
    async (
      input: Omit<SimulationScenario, 'id' | 'createdAt'>,
    ): Promise<SimulationScenario> => {
      if (!hasPermission('run_simulation')) {
        const msg = `Role "${activeOperator.role}" cannot save counterfactual scenarios.`;
        showToast('error', msg);
        throw new Error(msg);
      }
      const created: SimulationScenario = {
        ...input,
        id: `sim-${Date.now().toString(36)}`,
        createdAt: new Date().toISOString(),
      };
      setScenarios((prev) => [created, ...prev]);
      const radius = computeBlastRadius(created.compromisedId, nodes, edges, {
        maxHops: created.maxHops,
        mitigatedEdgeIds: created.mitigatedEdgeIds,
      });
      try {
        if (user && isCloudTenantId(activeTenant.id)) {
          await saveSimulationToCloud(
            activeTenant.id,
            user.uid,
            created,
            radius.reachableResourceIds.length,
            radius.criticalResourceIds.length,
          );
        }
      } catch (err) {
        const msg = friendlyErrorMessage(err, 'Counterfactual scenario could not be saved to the cloud.');
        showToast('error', msg);
        appendLocalAuditAndEvidence(
          'counterfactual.scenario.cloud_failed',
          'simulation',
          created.id,
          `Cloud save failed for scenario "${created.name}".`,
          'simulation',
        );
        return created;
      }
      appendLocalAuditAndEvidence(
        'counterfactual.scenario.saved',
        'simulation',
        created.id,
        `Saved counterfactual scenario "${created.name}" (${radius.criticalResourceIds.length} critical assets reachable).`,
        'simulation',
      );
      showToast('success', `Saved simulation "${created.name}".`);
      return created;
    },
    [nodes, edges, user, activeTenant.id, appendLocalAuditAndEvidence, showToast, hasPermission, activeOperator.role],
  );

  const createRemediationDraft = useCallback(
    async (params: {
      title: string;
      findingId: string;
      ruleId?: string;
      targetEdgeId: string;
      proposedAction: RemediationActionType;
      proposedPermission: string;
      businessJustification: string;
    }): Promise<ActionResult> => {
      if (!hasPermission('propose_remediation')) {
        const denied = `Role "${activeOperator.role}" cannot propose remediation changes.`;
        showToast('error', denied);
        return { ok: false, message: denied };
      }
      const edge = edges.find((e) => e.id === params.targetEdgeId);
      if (!edge) {
        const msg = `Target edge "${params.targetEdgeId}" does not exist in the workspace graph; remediation draft rejected.`;
        showToast('error', msg);
        appendLocalAuditAndEvidence(
          'remediation.plan.rejected',
          'remediation_plan',
          params.targetEdgeId,
          msg,
        );
        return { ok: false, message: msg };
      }
      const title = sanitizeUntrustedMetadata(params.title, 160);
      const businessJustification = sanitizeUntrustedMetadata(params.businessJustification, 2000);
      // Draft counters must be derived from a real simulation of the proposed
      // change instead of hardcoded estimates: before/after path counts against
      // the target invariant, preservation checks over reachable invariants,
      // and the risk reduction computed from the path-count delta.
      const targetRule =
        rules.find((r) => r.id === params.ruleId) ??
        rules.find((r) => r.condition.type === 'unreachable');
      if (!targetRule) {
        const msg = 'No PathSpec invariant is available to simulate draft counters; remediation draft rejected.';
        showToast('error', msg);
        return { ok: false, message: msg };
      }
      const preservationRules = rules.filter((r) => r.condition.type === 'reachable');
      const nextMitigated = Array.from(new Set([...mitigatedEdgeIds, params.targetEdgeId]));
      let verification: ReturnType<typeof simulateRemediationAndVerify>;
      try {
        verification = simulateRemediationAndVerify(
          targetRule,
          preservationRules,
          nodes,
          edges,
          nextMitigated,
          params.proposedAction,
        );
      } catch (err) {
        const msg = friendlyErrorMessage(err, 'Remediation simulation failed before draft counters could be derived.');
        showToast('error', msg);
        return { ok: false, message: msg };
      }
      const beforePathCount = verification.before.pathsFound.length;
      const afterPathCount = verification.after.pathsFound.length;
      const rawReduction =
        beforePathCount > 0
          ? Math.round(((beforePathCount - afterPathCount) / beforePathCount) * 100)
          : 0;
      const riskReductionEstimate = Math.min(100, Math.max(0, rawReduction));
      const preservationChecks = verification.preservationResults.map((pr) => ({
        ruleId: pr.rule.id,
        ruleName: pr.rule.name,
        passed: pr.result.outcome === 'PASS',
      }));
      const id = `rem-${Date.now().toString(36)}`;
      const now = new Date().toISOString();
      const draft: RemediationPlan = {
        id,
        findingId: params.findingId,
        ruleId: params.ruleId,
        title,
        affectedIdentityId: edge.source,
        targetEdgeId: params.targetEdgeId,
        currentPermission: edge.permissionScope,
        proposedPermission: sanitizeUntrustedMetadata(params.proposedPermission, 160),
        proposedAction: params.proposedAction,
        businessJustification,
        riskReductionEstimate,
        status: 'proposed',
        proposedBy: activeOperator.id,
        approvedBy: null,
        approvalExpiresAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
        idempotencyKey: `idem-${id}`,
        rollbackInstructions: `Restore edge ${params.targetEdgeId} (${edge.permissionScope ?? 'grant'}) in source IAM provider.`,
        beforePathCount,
        afterPathCount,
        preservationChecks,
        createdAt: now,
        updatedAt: now,
      };
      setRemediations((prev) => [draft, ...prev]);
      setSelectedRemediationId(id);
      try {
        if (user && isCloudTenantId(activeTenant.id)) {
          await saveRemediationToCloud(activeTenant.id, user.uid, draft);
        }
      } catch (err) {
        const msg = friendlyErrorMessage(err, 'Remediation draft could not be saved to the cloud.');
        showToast('error', msg);
        appendLocalAuditAndEvidence(
          'remediation.plan.cloud_failed',
          'remediation_plan',
          id,
          `Cloud save failed for draft remediation "${draft.title}".`,
        );
        return { ok: false, message: msg };
      }
      appendLocalAuditAndEvidence(
        'remediation.plan.proposed',
        'remediation_plan',
        id,
        `Drafted remediation "${draft.title}" targeting ${draft.targetEdgeId}.`,
      );
      showToast('success', 'Created draft remediation plan.');
      return { ok: true, message: 'Created remediation draft.' };
    },
    [
      hasPermission,
      activeOperator,
      edges,
      nodes,
      rules,
      mitigatedEdgeIds,
      user,
      activeTenant.id,
      appendLocalAuditAndEvidence,
      showToast,
    ],
  );

  const simulateRemediation = useCallback(
    async (remId: string): Promise<ActionResult> => {
      if (!hasPermission('run_simulation')) {
        const msg = `Role "${activeOperator.role}" cannot run remediation simulations.`;
        showToast('error', msg);
        return { ok: false, message: msg };
      }
      const rem = remediations.find((r) => r.id === remId);
      if (!rem) return { ok: false, message: 'Remediation plan not found.' };

      const targetRule =
        rules.find((r) => r.id === rem.ruleId) ??
        rules.find((r) => r.condition.type === 'unreachable');
      if (!targetRule) {
        const msg = 'No unreachable target invariant is available for simulation.';
        showToast('error', msg);
        return { ok: false, message: msg };
      }
      const preservationRules = rules.filter(
        (r) => r.condition.type === 'reachable',
      );
      const nextMitigated = Array.from(
        new Set([...mitigatedEdgeIds, rem.targetEdgeId]),
      );

      const verification = simulateRemediationAndVerify(
        targetRule,
        preservationRules,
        nodes,
        edges,
        nextMitigated,
        rem.proposedAction,
      );

      const updated: RemediationPlan = {
        ...rem,
        status: 'simulated',
        beforePathCount: verification.before.pathsFound.length,
        afterPathCount: verification.after.pathsFound.length,
        preservationChecks: verification.preservationResults.map((pr) => ({
          ruleId: pr.rule.id,
          ruleName: pr.rule.name,
          passed: pr.result.outcome === 'PASS',
        })),
        updatedAt: new Date().toISOString(),
      };

      try {
        if (user && isCloudTenantId(activeTenant.id)) {
          await updateRemediationTransitionInCloud(activeTenant.id, remId, {
            status: updated.status,
            beforePathCount: updated.beforePathCount,
            afterPathCount: updated.afterPathCount,
            preservationPassed: verification.allPreserved,
          });
        }
      } catch (err) {
        const msg = friendlyErrorMessage(err, 'Remediation simulation could not be saved to the cloud.');
        showToast('error', msg);
        return { ok: false, message: msg };
      }
      setRemediations((prev) =>
        prev.map((r) => (r.id === remId ? updated : r)),
      );
      appendLocalAuditAndEvidence(
        'remediation.simulated',
        'remediation_plan',
        remId,
        `Simulated "${rem.title}": before=${updated.beforePathCount} paths, after=${updated.afterPathCount} paths, operational preservation=${verification.allPreserved ? 'PASS' : 'FAIL'}.`,
        'simulation',
      );
      showToast(
        verification.remediationVerified ? 'success' : 'error',
        verification.remediationVerified
          ? 'Simulation verified: target path eliminated & legitimate access preserved.'
          : 'Simulation warning: check residual paths or preservation impact.',
      );
      return { ok: true, message: 'Simulation completed.' };
    },
    [
      remediations,
      rules,
      mitigatedEdgeIds,
      nodes,
      edges,
      appendLocalAuditAndEvidence,
      showToast,
      hasPermission,
      activeOperator.role,
      user,
      activeTenant.id,
    ],
  );

  const approveRemediation = useCallback(
    async (remId: string): Promise<ActionResult> => {
      const rem = remediations.find((r) => r.id === remId);
      if (!rem) return { ok: false, message: 'Remediation plan not found.' };

      const effectiveProposer =
        user && rem.proposedBy === user.uid ? activeOperator.id : rem.proposedBy;
      const check = canApproveRemediation(
        activeOperator.id,
        activeOperator.role,
        effectiveProposer,
      );
      if (!check.allowed) {
        showToast('error', check.reason || 'Approval blocked.');
        return { ok: false, message: check.reason || 'Approval blocked.' };
      }

      const updated: RemediationPlan = {
        ...rem,
        status: 'approved',
        approvedBy: activeOperator.name,
        updatedAt: new Date().toISOString(),
      };
      try {
        if (user && isCloudTenantId(activeTenant.id)) {
          await updateRemediationTransitionInCloud(activeTenant.id, remId, {
            status: 'approved',
            approvedByUid: user.uid,
          });
        }
      } catch (err) {
        const msg = friendlyErrorMessage(err, 'Approval could not be saved to the cloud.');
        showToast('error', msg);
        return { ok: false, message: msg };
      }
      setRemediations((prev) =>
        prev.map((r) => (r.id === remId ? updated : r)),
      );
      appendLocalAuditAndEvidence(
        'remediation.approved',
        'remediation_plan',
        remId,
        `Approved by ${activeOperator.name} (${activeOperator.role}) under separation-of-duties control.`,
      );
      showToast('success', `Approved "${rem.title}". Ready to apply in simulation.`);
      return { ok: true, message: 'Approved.' };
    },
    [remediations, activeOperator, appendLocalAuditAndEvidence, showToast, user, activeTenant.id],
  );

  const applyRemediationSim = useCallback(
    async (remId: string): Promise<ActionResult> => {
      if (!hasPermission('run_simulation')) {
        const msg = `Role "${activeOperator.role}" cannot apply simulated remediations.`;
        showToast('error', msg);
        return { ok: false, message: msg };
      }
      const rem = remediations.find((r) => r.id === remId);
      if (!rem) return { ok: false, message: 'Remediation plan not found.' };
      if (rem.status !== 'approved' && rem.status !== 'applied_sim') {
        const msg = 'Remediation must pass peer CISO/Owner approval before simulation apply.';
        showToast('error', msg);
        return { ok: false, message: msg };
      }

      const nextMitigated = Array.from(
        new Set([...mitigatedEdgeIds, rem.targetEdgeId]),
      );
      const runResults = reEvaluateAllWithMitigations(rules, nextMitigated);

      const targetRule =
        rules.find((r) => r.id === rem.ruleId) ??
        rules.find((r) => r.condition.type === 'unreachable');
      const targetRuleId =
        targetRule?.id ?? 'deny-reporting-agent-prod-ledger';
      const targetAfter = runResults.find((r) => r.ruleId === targetRuleId);
      const preservationPassed = runResults
        .filter((r) =>
          rules.find((rule) => rule.id === r.ruleId)?.condition.type === 'reachable',
        )
        .every((r) => r.outcome === 'PASS');

      const verified =
        Boolean(targetAfter) &&
        targetAfter?.outcome === 'PASS' &&
        preservationPassed;

      try {
        if (user && isCloudTenantId(activeTenant.id)) {
          await updateRemediationTransitionInCloud(activeTenant.id, remId, {
            status: verified ? 'verified' : 'applied_sim',
          });
        }
      } catch (err) {
        const msg = friendlyErrorMessage(err, 'Remediation apply could not be saved to the cloud.');
        showToast('error', msg);
        return { ok: false, message: msg };
      }
      setMitigatedEdgeIds(nextMitigated);
      setRemediations((prev) =>
        prev.map((r) =>
          r.id === remId
            ? {
                ...r,
                status: verified ? 'verified' : 'applied_sim',
                updatedAt: new Date().toISOString(),
              }
            : r,
        ),
      );
      appendLocalAuditAndEvidence(
        'remediation.applied_and_verified',
        'remediation_plan',
        remId,
        `Applied simulated mitigation on ${rem.targetEdgeId}. PathSpec re-verification: ${verified ? 'VERIFIED PASS' : 'PARTIAL'}.`,
      );
      showToast(
        'success',
        `Applied in counterfactual workspace & re-verified PathSpec invariants (${verified ? 'PASS' : 'CHECK'}).`,
      );
      return { ok: true, message: 'Applied and verified.' };
    },
    [
      remediations,
      mitigatedEdgeIds,
      reEvaluateAllWithMitigations,
      rules,
      appendLocalAuditAndEvidence,
      showToast,
      hasPermission,
      activeOperator.role,
      user,
      activeTenant.id,
    ],
  );

  const rollbackRemediation = useCallback(
    async (remId: string): Promise<ActionResult> => {
      if (!hasPermission('run_simulation')) {
        const msg = `Role "${activeOperator.role}" cannot roll back simulated remediations.`;
        showToast('error', msg);
        return { ok: false, message: msg };
      }
      const rem = remediations.find((r) => r.id === remId);
      if (!rem) return { ok: false, message: 'Remediation plan not found.' };
      try {
        if (user && isCloudTenantId(activeTenant.id)) {
          await updateRemediationTransitionInCloud(activeTenant.id, remId, {
            status: 'rolled_back',
          });
        }
      } catch (err) {
        const msg = friendlyErrorMessage(err, 'Rollback could not be saved to the cloud.');
        showToast('error', msg);
        return { ok: false, message: msg };
      }
      const nextMitigated = mitigatedEdgeIds.filter(
        (id) => id !== rem.targetEdgeId,
      );
      setMitigatedEdgeIds(nextMitigated);
      reEvaluateAllWithMitigations(rules, nextMitigated);
      setRemediations((prev) =>
        prev.map((r) =>
          r.id === remId
            ? { ...r, status: 'rolled_back', updatedAt: new Date().toISOString() }
            : r,
        ),
      );
      appendLocalAuditAndEvidence(
        'remediation.rolled_back',
        'remediation_plan',
        remId,
        `Rolled back simulated change on ${rem.targetEdgeId}. Baseline graph restored.`,
      );
      showToast('info', `Rolled back "${rem.title}" in workspace simulation.`);
      return { ok: true, message: 'Rolled back.' };
    },
    [
      remediations,
      mitigatedEdgeIds,
      reEvaluateAllWithMitigations,
      rules,
      appendLocalAuditAndEvidence,
      showToast,
      hasPermission,
      activeOperator.role,
      user,
      activeTenant.id,
    ],
  );

  const importJsonBundle = useCallback(
    async (bundle: unknown): Promise<ActionResult> => {
      if (!hasPermission('manage_integrations')) {
        return {
          ok: false,
          message: `Role "${activeOperator.role}" cannot import integration snapshots.`,
        };
      }
      try {
        importControllerRef.current?.abort();
        const controller = new AbortController();
        importControllerRef.current = controller;
        const payload =
          bundle && typeof bundle === 'object' && !Array.isArray(bundle)
            ? { ...(bundle as Record<string, unknown>), tenantId: isCloudTenantId(activeTenant.id) ? activeTenant.id : undefined }
            : bundle;
        const resp = await fetch('/api/v1/integrations/import', {
          signal: controller.signal,
          credentials: 'same-origin',
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...csrfTokenHeader('POST', undefined),
          },
          body: JSON.stringify(payload),
        });
        const data = await resp.json();
        if (!mountedRef.current) {
          return { ok: false, message: 'Workspace view closed before the import finished.' };
        }
        if (!resp.ok) {
          const detailText = (d: unknown): string => {
            if (d && typeof d === 'object' && typeof (d as { message?: unknown }).message === 'string') {
              return (d as { message: string }).message;
            }
            return String(d);
          };
          const rawMsg = data.details
            ? data.details.map((d: unknown) => detailText(d)).join('; ')
            : data.error;
          const errMsg = friendlyErrorMessage(rawMsg ?? '', 'Import validation failed.');
          showToast('error', errMsg);
          return { ok: false, message: errMsg };
        }
        const existingNodeIds = new Set(nodes.map((n) => n.id));
        const existingEdgeIds = new Set(edges.map((e) => e.id));
        const nextNodes = [
          ...nodes,
          ...(data.nodes as GraphNode[]).filter((n) => !existingNodeIds.has(n.id)),
        ];
        const importEntitlements = getPlanEntitlements(activeTenant.plan);
        if (nextNodes.length > importEntitlements.maxIdentities) {
          const limitMsg = `${importEntitlements.label} allows up to ${importEntitlements.maxIdentities.toLocaleString()} identities & resources. This import would bring the workspace to ${nextNodes.length.toLocaleString()}.`;
          showToast('error', limitMsg);
          return { ok: false, message: limitMsg };
        }
        const nextEdges = [
          ...edges,
          ...(data.edges as GraphEdge[]).filter((e) => !existingEdgeIds.has(e.id)),
        ];
        setNodes(nextNodes);
        setEdges(nextEdges);
        if (user && isCloudTenantId(activeTenant.id)) {
          void reportBillingUsage(activeTenant.id, {
            identities: nextNodes.length,
            rules: rules.length,
          }).catch(() => undefined);
        }

        // Immediately re-evaluate enabled PathSpec invariants against the
        // projected graph so imported exposure is never invisible to assurance.
        const newRuns: PathSpecExecutionResult[] = [];
        const nextLatest: Record<string, PathSpecExecutionResult> = {};
        for (const rule of rules) {
          if (!rule.enabled) continue;
          const result = evaluatePathSpecRule(rule, nextNodes, nextEdges, {
            mitigatedEdgeIds,
          });
          nextLatest[rule.id] = result;
          newRuns.push(result);
        }
        if (newRuns.length > 0) {
          setLatestResults((prev) => ({ ...prev, ...nextLatest }));
          setExecutionHistory((prev) => [...newRuns, ...prev].slice(0, 60));
        }

        appendLocalAuditAndEvidence(
          'integration.json_imported',
          'integration',
          data.sourceName,
          `Projected ${data.nodesImported} identities and ${data.edgesImported} edges from ${data.sourceName}.`,
          'observation',
        );
        showToast(
          'success',
          `Projected ${data.nodesImported} node(s) & ${data.edgesImported} edge(s) into Thread Map.`,
        );
        return { ok: true, message: 'Snapshot projected.' };
      } catch (err) {
        if ((err as { name?: string }).name === 'AbortError') {
          return { ok: false, message: 'Import cancelled.' };
        }
        const msg = friendlyErrorMessage(err, 'Network error while importing the snapshot.');
        showToast('error', msg);
        return { ok: false, message: msg };
      }
    },
    [
      hasPermission,
      activeOperator.role,
      user,
      nodes,
      edges,
      rules,
      mitigatedEdgeIds,
      activeTenant.id,
      activeTenant.plan,
      appendLocalAuditAndEvidence,
      showToast,
    ],
  );

  const toggleConnectorSync = useCallback(
    (connectorId: string) => {
      if (!hasPermission('manage_integrations')) {
        showToast('error', `Role "${activeOperator.role}" cannot modify connectors.`);
        return;
      }
      setIntegrations((prev) =>
        prev.map((c) => {
          if (c.id !== connectorId) return c;
          if (c.status === 'degraded') {
            return {
              ...c,
              status: 'connected',
              coveragePct: 94,
              errorMessage: null,
              lastSyncAt: new Date().toISOString(),
            };
          }
          return {
            ...c,
            lastSyncAt: new Date().toISOString(),
          };
        }),
      );
      appendLocalAuditAndEvidence(
        'integration.connector.synced',
        'connector',
        connectorId,
        `Refreshed demonstration connector snapshot for ${connectorId}.`,
        'observation',
      );
      showToast('success', 'Connector snapshot refreshed.');
    },
    [hasPermission, activeOperator.role, appendLocalAuditAndEvidence, showToast],
  );

  const applyWizardConfiguration = useCallback(
    async (config: WizardConfigState): Promise<ActionResult> => {
      if (!hasPermission('manage_integrations')) {
        const denied = `Role "${activeOperator.role}" cannot provision workspace configuration. Requires Integration Admin, CISO, or Owner persona.`;
        showToast('error', denied);
        return { ok: false, message: denied };
      }
      const s4 = validateWizardStep(4, config, integrations);
      if (!s4.valid) {
        return { ok: false, message: s4.summary };
      }

      let createdNewTenant = false;
      if (config.mode === 'create') {
        if (user) {
          let created: TenantWorkspace | null = null;
          try {
            created = await createCustomTenant(
              user,
              config.organizationName.trim(),
              config.plan,
            );
          } catch (err) {
            const msg = friendlyErrorMessage(err, 'Workspace provisioning could not complete.');
            showToast('error', msg);
            return { ok: false, message: msg };
          }
          if (!created) {
            const msg = 'Cloud workspace provisioning returned no tenant record.';
            showToast('error', msg);
            return { ok: false, message: msg };
          }
          setTenants((prev) => mergeTenantLists(prev, [created]));
          setActiveTenantId(created.id);
          applyTenantSlice(null);
          createdNewTenant = true;
          const createdEntitlements = getPlanEntitlements(created.plan);
          if (config.plan !== 'foundation' && created.plan === 'foundation') {
            const tierLabel = getPlanEntitlements(config.plan).label;
            const msg = `${tierLabel} requires Paystack checkout before provisioning; this workspace was created on Foundation. Upgrade from Billing & Plan to unlock ${tierLabel} entitlements.`;
            showToast('error', msg);
            return { ok: false, message: msg };
          }
          try {
            await updateTenantSettingsInCloud(created.id, {
              retentionDays: Math.min(config.retentionDays, createdEntitlements.maxRetentionDays),
              aiEnabled: config.aiEnabled && createdEntitlements.aiAnalyst,
            });
          } catch (err) {
            const msg = friendlyErrorMessage(err, 'Workspace settings could not be saved to the cloud.');
            showToast('error', msg);
            return { ok: false, message: msg };
          }
        } else {
          if (config.plan !== 'foundation') {
            const requestedLabel = getPlanEntitlements(config.plan).label;
            showToast(
              'info',
              `Local demonstration workspaces run on Foundation (retention capped at ${getPlanEntitlements('foundation').maxRetentionDays} days); sign in to provision the ${requestedLabel} tier.`,
            );
          }
          const localEntitlements = getPlanEntitlements('foundation');
          const localTenant: TenantWorkspace = {
            id: `wiz-${config.organizationSlug}-${Date.now().toString(36)}`,
            name: config.organizationName.trim(),
            slug: config.organizationSlug.trim(),
            plan: 'foundation',
            isDemo: true,
            retentionDays: Math.min(config.retentionDays, localEntitlements.maxRetentionDays),
            aiEnabled: config.aiEnabled && localEntitlements.aiAnalyst,
            lastSyncAt: new Date().toISOString(),
            snapshotId: `snap-${Date.now().toString(36)}`,
          };
          setTenants((prev) => mergeTenantLists(prev, [localTenant]));
          setActiveTenantId(localTenant.id);
          applyTenantSlice(null);
          createdNewTenant = true;
        }
      } else {
        const updateEntitlements = getPlanEntitlements(activeTenant.plan);
        const boundedRetention = Math.min(config.retentionDays, updateEntitlements.maxRetentionDays);
        setTenants((prev) =>
          prev.map((t) =>
            t.id === activeTenant.id
              ? {
                  ...t,
                  name: config.organizationName.trim(),
                  slug: config.organizationSlug.trim(),
                  plan: t.plan,
                  retentionDays: boundedRetention,
                  aiEnabled: config.aiEnabled && updateEntitlements.aiAnalyst,
                  lastSyncAt: new Date().toISOString(),
                }
              : t,
          ),
        );
        if (user && isCloudTenantId(activeTenant.id)) {
          try {
            await updateTenantSettingsInCloud(activeTenant.id, {
              name: config.organizationName.trim(),
              retentionDays: boundedRetention,
              aiEnabled: config.aiEnabled && updateEntitlements.aiAnalyst,
            });
          } catch (err) {
            const msg = friendlyErrorMessage(err, 'Workspace settings could not be saved to the cloud.');
            showToast('error', msg);
            return { ok: false, message: msg };
          }
        }
      }

      // Baseline data for materialization: a freshly created tenant starts
      // from the canonical synthetic baseline, while update mode edits the
      // currently active tenant slice.
      const workingNodes = createdNewTenant
        ? SEED_NODES.map((n) =>
            config.autoFlagUnownedAgents &&
            !n.owner &&
            (n.category === 'ai_agent' ||
              n.category === 'agent_sub' ||
              n.category === 'mcp_server')
              ? {
                  ...n,
                  riskIndicators: Array.from(
                    new Set([
                      ...n.riskIndicators,
                      'Unowned AI/MCP identity auto-flagged by setup wizard',
                    ]),
                  ),
                }
              : n,
          )
        : config.autoFlagUnownedAgents
          ? nodes.map((n) =>
              !n.owner &&
              (n.category === 'ai_agent' ||
                n.category === 'agent_sub' ||
                n.category === 'mcp_server')
                ? {
                    ...n,
                    riskIndicators: Array.from(
                      new Set([
                        ...n.riskIndicators,
                        'Unowned AI/MCP identity auto-flagged by setup wizard',
                      ]),
                    ),
                  }
                : n,
            )
          : nodes;
      const workingEdges = createdNewTenant ? SEED_EDGES : edges;
      const workingMitigated = createdNewTenant ? [] : mitigatedEdgeIds;
      if (!createdNewTenant) {
        setNodes(workingNodes);
      } else {
        setNodes(workingNodes);
      }

      // Sync selected connectors
      const nowIso = new Date().toISOString();
      setIntegrations((prev) =>
        prev.map((conn) => {
          const isSelected = config.selectedConnectorIds.includes(conn.id);
          if (!isSelected) return conn;
          return {
            ...conn,
            status: 'connected',
            coveragePct: conn.status === 'degraded' ? 94 : conn.coveragePct,
            errorMessage: null,
            lastSyncAt: nowIso,
          };
        }),
      );

      // Materialize starter PathSpec invariants
      const nextRules = [...(createdNewTenant ? SEED_PATHSPEC_RULES : rules)];
      for (const tplId of config.starterRuleTemplateIds) {
        const yamlText = buildPathSpecYamlFromTemplate(tplId, config.maxHopDepth);
        if (!yamlText) continue;
        const parsed = parseAndValidatePathSpecYaml(yamlText);
        if (!parsed.valid || !parsed.rule) continue;
        const idx = nextRules.findIndex((r) => r.id === parsed.rule!.id);
        if (idx >= 0) {
          nextRules[idx] = parsed.rule;
        } else {
          nextRules.unshift(parsed.rule);
        }
      }
      setRules(nextRules);

      // Recompute deterministic results over the post-provisioning rules so
      // the workspace never shows stale outcomes from another tenant.
      const nextLatest: Record<string, PathSpecExecutionResult> = {};
      const runs: PathSpecExecutionResult[] = [];
      for (const r of nextRules) {
        if (!r.enabled) continue;
        const res = evaluatePathSpecRule(r, workingNodes, workingEdges, {
          mitigatedEdgeIds: workingMitigated,
        });
        nextLatest[r.id] = res;
        runs.push(res);
      }
      setLatestResults(nextLatest);
      setExecutionHistory((prev) => [...runs, ...prev].slice(0, 60));

      // Apply the wizard risk threshold as a generated alert rule.
      if (Number.isFinite(config.riskAlertThreshold)) {
        const threshold = Math.min(100, Math.max(1, Math.round(config.riskAlertThreshold)));
        setAlertRules((prev) => {
          const existing = prev.find((r) => r.id === 'alrt-wizard-risk-threshold');
          const rule: AlertRule = {
            id: 'alrt-wizard-risk-threshold',
            name: 'Setup Wizard Mean Risk Threshold',
            metric: 'mean_risk_score',
            threshold,
            severity: 'high',
            channel: 'webhook',
            enabled: true,
          };
          return existing
            ? prev.map((r) => (r.id === rule.id ? { ...r, threshold } : r))
            : [rule, ...prev];
        });
      }

      setAppliedWizardConfig(config);
      appendLocalAuditAndEvidence(
        'workspace.wizard.provisioned',
        'tenant',
        config.organizationSlug,
        `Provisioned "${config.organizationName.trim()}" (${config.region}, ${config.selectedConnectorIds.length} connectors, ${config.maxHopDepth}-hop PathSpec guard, ${config.starterRuleTemplateIds.length} starter rules, ${config.syncCadence} cadence, ${config.scopeMode}, SoD=${config.enforceSeparationOfDuties}, riskThreshold=${config.riskAlertThreshold}, autoFlagUnowned=${config.autoFlagUnownedAgents}).`,
      );
      showToast(
        'success',
        `Configuration applied for "${config.organizationName.trim()}" (${config.selectedConnectorIds.length} connectors active).`,
      );
      return { ok: true, message: 'Workspace configuration provisioned.' };
    },
    [
      integrations,
      user,
      activeTenant.id,
      rules,
      nodes,
      edges,
      mitigatedEdgeIds,
      appendLocalAuditAndEvidence,
      showToast,
      hasPermission,
      activeOperator.role,
      applyTenantSlice,
    ],
  );

  const setOnboardingPersona = useCallback(
    (persona: OnboardingPersonaId, quiet?: boolean) => {
      setOnboardingPersonaState(persona);
      try {
        localStorage.setItem('threadglass_onboarding_persona', persona);
      } catch {
        // ignore
      }
      const profile = ONBOARDING_ROLE_PROFILES.find((p) => p.id === persona);
      if (profile) {
        const matchingOp = OPERATOR_PERSONAS.find(
          (op) => op.role === profile.mappedTenantRole,
        );
        if (matchingOp) {
          setActiveOperatorId(matchingOp.id);
        }
        if (!quiet) {
          showToast('info', `Onboarding profile set to ${profile.label}.`);
        }
      }
    },
    [showToast],
  );

  const toggleChecklistStepManual = useCallback((stepId: string) => {
    setManualChecklistIds((prev) => {
      const next = prev.includes(stepId)
        ? prev.filter((id) => id !== stepId)
        : [...prev, stepId];
      try {
        localStorage.setItem('threadglass_manual_checklist', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const startGuidedTour = useCallback(
    (startStage = 1) => {
      const clamped = Math.max(1, Math.min(GUIDED_TOUR_STAGES.length, startStage));
      setGuidedTourStageState(clamped);
      setGuidedTourActive(true);
      const stageInfo = GUIDED_TOUR_STAGES.find((s) => s.stage === clamped);
      if (stageInfo) {
        navigate(stageInfo.targetPage);
      }
    },
    [navigate],
  );

  const stopGuidedTour = useCallback(() => {
    setGuidedTourActive(false);
  }, []);

  const setGuidedTourStage = useCallback(
    (stage: number) => {
      const clamped = Math.max(1, Math.min(GUIDED_TOUR_STAGES.length, stage));
      setGuidedTourStageState(clamped);
      const stageInfo = GUIDED_TOUR_STAGES.find((s) => s.stage === clamped);
      if (stageInfo) {
        navigate(stageInfo.targetPage);
      }
    },
    [navigate],
  );

  const inviteTeamMember = useCallback(
    async (email: string, role: TenantRole): Promise<ActionResult> => {
      if (!hasPermission('manage_members')) {
        const denied = `Role "${activeOperator.role}" cannot invite teammates. Requires Owner or CISO.`;
        showToast('error', denied);
        return { ok: false, message: denied };
      }
      const validation = validateTeamInviteEmail(email);
      if (!validation.valid) {
        return { ok: false, message: validation.error || 'Invalid email address.' };
      }
      const cleanEmail = email.trim().toLowerCase();
      if (visibleTeamInvites.some((i) => i.email === cleanEmail)) {
        return { ok: false, message: `${cleanEmail} already has an active invite.` };
      }
      let rec: TeamInviteRecord;
      if (user && isCloudTenantId(activeTenant.id)) {
        try {
          const cloudInvite = await createInviteInCloud(activeTenant.id, cleanEmail, role);
          rec = {
            id: cloudInvite.id,
            email: cloudInvite.email,
            role: cloudInvite.role,
            invitedAt: cloudInvite.invitedAt,
            status: 'pending',
            tenantId: activeTenant.id,
            inviteUrl: cloudInvite.inviteUrl,
            cloud: true,
          };
        } catch (err) {
          const msg = friendlyErrorMessage(err, 'Invitation could not be created.');
          showToast('error', msg);
          return { ok: false, message: msg };
        }
      } else {
        rec = {
          id: `inv-${Date.now().toString(36)}`,
          email: cleanEmail,
          role,
          invitedAt: new Date().toISOString(),
          status: 'pending',
          tenantId: activeTenant.id,
        };
      }
      setTeamInvites((prev) => {
        const next = [rec, ...prev];
        try {
          localStorage.setItem('threadglass_team_invites', JSON.stringify(next));
        } catch {
          // ignore
        }
        return next;
      });
      appendLocalAuditAndEvidence(
        'onboarding.teammate.invited',
        'user_invite',
        rec.id,
        `Invited ${cleanEmail} with role ${role.toUpperCase()}${rec.cloud ? ' (server invitation, email-bound)' : ''}.`,
      );
      showToast('success', `Invitation created for ${cleanEmail} (${role.toUpperCase()}).`);
      return { ok: true, message: 'Invitation created.' };
    },
    [visibleTeamInvites, appendLocalAuditAndEvidence, showToast, hasPermission, activeOperator.role, user, activeTenant.id],
  );

  const toggleTeamInviteStatus = useCallback(
    (inviteId: string) => {
      if (!hasPermission('manage_members')) {
        showToast('error', `Role "${activeOperator.role}" cannot change invitations.`);
        return;
      }
      setTeamInvites((prev) => {
      const next: TeamInviteRecord[] = prev.map((inv) =>
        inv.id === inviteId
          ? { ...inv, status: inv.status === 'pending' ? 'accepted' : 'pending' }
          : inv,
      );
      try {
        localStorage.setItem('threadglass_team_invites', JSON.stringify(next));
      } catch {
        // ignore
      }
        return next;
      });
    },
    [hasPermission, activeOperator.role, showToast],
  );

  const removeTeamInvite = useCallback(
    (inviteId: string) => {
      if (!hasPermission('manage_members')) {
        showToast('error', `Role "${activeOperator.role}" cannot remove invitations.`);
        return;
      }
      setTeamInvites((prev) => {
      const next = prev.filter((inv) => inv.id !== inviteId);
      try {
        localStorage.setItem('threadglass_team_invites', JSON.stringify(next));
      } catch {
        // ignore
      }
        return next;
      });
    },
    [hasPermission, activeOperator.role, showToast],
  );

  const toggleWatchlistNode = useCallback(
    (nodeId: string) => {
      const exists = watchlistedNodeIds.includes(nodeId);
      const next = exists
        ? watchlistedNodeIds.filter((id) => id !== nodeId)
        : [nodeId, ...watchlistedNodeIds];
      setWatchlistedNodeIds(next);
      showToast(
        'info',
        exists ? `Removed ${nodeId} from Watchlist.` : `Pinned ${nodeId} to Watchlist.`,
      );
    },
    [watchlistedNodeIds, showToast],
  );

  const assignNodeOwner = useCallback(
    (nodeIds: string[], ownerName: string): ActionResult => {
      if (!hasPermission('propose_remediation')) {
        const denied = `Role "${activeOperator.role}" cannot assign identity ownership.`;
        showToast('error', denied);
        return { ok: false, message: denied };
      }
      const cleanOwner = ownerName.trim();
      if (cleanOwner.length < 2) {
        return { ok: false, message: 'Owner name must be at least 2 characters.' };
      }
      if (nodeIds.length === 0) {
        return { ok: false, message: 'Select at least one node to assign ownership.' };
      }
      const targetSet = new Set(nodeIds);
      setNodes((prev) =>
        prev.map((n) => (targetSet.has(n.id) ? { ...n, owner: cleanOwner } : n)),
      );
      appendLocalAuditAndEvidence(
        'identity.ownership.assigned',
        'graph_node',
        nodeIds[0],
        `Assigned owner "${cleanOwner}" to ${nodeIds.length} identity/resource node(s).`,
      );
      showToast(
        'success',
        `Assigned "${cleanOwner}" to ${nodeIds.length} node(s).`,
      );
      return { ok: true, message: 'Ownership updated.' };
    },
    [appendLocalAuditAndEvidence, showToast, hasPermission, activeOperator.role],
  );

  const alertNotifications = useMemo(() => {
    const evaluated = evaluateAlertRules({
      rules: alertRules,
      findings,
      pathspecRules: rules,
      latestResults,
      nodes,
      integrations,
    });
    return evaluated.map((a) => ({
      ...a,
      status: alertStatusMap[a.id] ?? a.status,
    }));
  }, [alertRules, findings, rules, latestResults, nodes, integrations, alertStatusMap]);

  const createAlertRule = useCallback(
    (params: {
      name: string;
      metric: AlertRuleMetric;
      threshold: number;
      severity: AlertRule['severity'];
      channel: AlertRule['channel'];
    }): ActionResult => {
      if (!hasPermission('propose_remediation')) {
        return {
          ok: false,
          message: `Role "${activeOperator.role}" cannot create alert rules.`,
        };
      }
      const cleanName = params.name.trim();
      if (cleanName.length < 3) {
        return { ok: false, message: 'Alert rule name must be at least 3 characters.' };
      }
      const rule: AlertRule = {
        id: `alrt-${Date.now().toString(36)}`,
        name: cleanName,
        metric: params.metric,
        threshold: Math.max(1, params.threshold),
        severity: params.severity,
        channel: params.channel,
        enabled: true,
      };
      setAlertRules((prev) => [rule, ...prev]);
      appendLocalAuditAndEvidence(
        'alert_rule.created',
        'alert_rule',
        rule.id,
        `Created alert rule "${cleanName}" (${params.metric} >= ${params.threshold}).`,
      );
      showToast('success', `Alert rule "${cleanName}" activated.`);
      return { ok: true, message: 'Alert rule created.' };
    },
    [appendLocalAuditAndEvidence, showToast, hasPermission, activeOperator.role],
  );

  const toggleAlertRule = useCallback(
    (ruleId: string) => {
      if (!hasPermission('propose_remediation')) {
        showToast('error', `Role "${activeOperator.role}" cannot toggle alert rules.`);
        return;
      }
      setAlertRules((prev) =>
        prev.map((r) => (r.id === ruleId ? { ...r, enabled: !r.enabled } : r)),
      );
    },
    [hasPermission, activeOperator.role, showToast],
  );

  const deleteAlertRule = useCallback(
    (ruleId: string) => {
      if (!hasPermission('propose_remediation')) {
        showToast('error', `Role "${activeOperator.role}" cannot delete alert rules.`);
        return;
      }
      setAlertRules((prev) => prev.filter((r) => r.id !== ruleId));
    },
    [hasPermission, activeOperator.role, showToast],
  );

  const acknowledgeAlert = useCallback(
    (alertId: string) => {
      if (!hasPermission('run_simulation')) {
        showToast('error', `Role "${activeOperator.role}" cannot acknowledge alerts.`);
        return;
      }
      setAlertStatusMap((prev) => ({ ...prev, [alertId]: 'acknowledged' }));
    },
    [hasPermission, activeOperator.role, showToast],
  );

  const resolveAlert = useCallback(
    (alertId: string) => {
      if (!hasPermission('run_simulation')) {
        showToast('error', `Role "${activeOperator.role}" cannot resolve alerts.`);
        return;
      }
      setAlertStatusMap((prev) => ({ ...prev, [alertId]: 'resolved' }));
    },
    [hasPermission, activeOperator.role, showToast],
  );

  const captureSnapshot = useCallback(
    (label: string) => {
      if (!hasPermission('run_simulation')) {
        showToast('error', `Role "${activeOperator.role}" cannot capture posture snapshots.`);
        return;
      }
      const snap = captureWorkspaceSnapshot({
        label,
        nodes,
        edges,
        findings,
        rules,
        latestResults,
        integrations,
        mitigatedEdgeIds,
      });
      setSnapshots((prev) => [snap, ...prev]);
      appendLocalAuditAndEvidence(
        'posture.snapshot.captured',
        'snapshot',
        snap.id,
        `Captured posture snapshot "${snap.label}" (${snap.openFindingsCount} findings, ${snap.passingPathSpecs}/${snap.totalPathSpecs} PathSpec pass).`,
        'observation',
      );
      showToast('success', `Captured snapshot "${snap.label}".`);
    },
    [
      nodes,
      edges,
      findings,
      rules,
      latestResults,
      integrations,
      mitigatedEdgeIds,
      appendLocalAuditAndEvidence,
      showToast,
      hasPermission,
      activeOperator.role,
    ],
  );

  const deleteSnapshot = useCallback(
    (snapshotId: string) => {
      if (!hasPermission('run_simulation')) {
        showToast('error', `Role "${activeOperator.role}" cannot delete snapshots.`);
        return;
      }
      setSnapshots((prev) => prev.filter((s) => s.id !== snapshotId));
    },
    [hasPermission, activeOperator.role, showToast],
  );

  const onboardingChecklist = useMemo(
    () =>
      buildOnboardingChecklist({
        appliedWizardConfig,
        visitedPages,
        integrations,
        mitigatedEdgeIds,
        executionHistory,
        remediations,
        manualCompletedIds: manualChecklistIds,
        alertRulesCount: alertRules.length,
        snapshotsCount: snapshots.length,
        teamInvitesCount: teamInvites.length,
      }),
    [
      appliedWizardConfig,
      visitedPages,
      integrations,
      mitigatedEdgeIds,
      executionHistory,
      remediations,
      manualChecklistIds,
      alertRules.length,
      snapshots.length,
      teamInvites.length,
    ],
  );

  const onboardingProgress = useMemo(
    () => computeOnboardingProgress(onboardingChecklist),
    [onboardingChecklist],
  );

  const value: WorkspaceContextValue = {
    enteredWorkspace,
    enterWorkspace,
    exitToLanding,
    activePage,
    navigate,
    selectedNodeId,
    setSelectedNodeId,
    selectedFindingId,
    setSelectedFindingId,
    selectedRuleId,
    setSelectedRuleId,
    selectedRemediationId,
    setSelectedRemediationId,
    analystOpen,
    setAnalystOpen,
    analystPrompt,
    setAnalystPrompt,
    analystFocusNodeId,
    openAnalystWithPrompt,
    user,
    authLoading,
    hydratingTenant,
    apiReachable,
    handleSignIn,
    handleSignOut,
    authModalOpen,
    closeAuthModal,
    submitAuth,
    verificationRequired: Boolean(user && !user.emailVerified),
    resendVerificationEmail,
    tenants,
    activeTenant,
    switchTenant,
    createOrganization,
    updateTenantSettings,
    syncTenantPlan,
    activeOperator,
    setActiveOperatorById: setActiveOperatorId,
    hasPermission,
    nodes,
    edges,
    mitigatedEdgeIds,
    findings,
    rules,
    latestResults,
    executionHistory,
    scenarios,
    remediations,
    evidence,
    auditLogs,
    integrations,
    toastMessage,
    dismissToast,
    showToast,
    toggleMitigatedEdge,
    applyMitigationSet,
    resetMitigations,
    runPathSpecRule,
    runAllPathSpecRules,
    upsertPathSpecRule,
    saveScenario,
    createRemediationDraft,
    simulateRemediation,
    approveRemediation,
    applyRemediationSim,
    rollbackRemediation,
    importJsonBundle,
    toggleConnectorSync,
    appliedWizardConfig,
    applyWizardConfiguration,
    onboardingPersona,
    setOnboardingPersona,
    visitedPages,
    onboardingChecklist,
    onboardingProgress,
    toggleChecklistStepManual,
    guidedTourActive,
    guidedTourStage,
    startGuidedTour,
    stopGuidedTour,
    setGuidedTourStage,
    teamInvites,
    inviteTeamMember,
    toggleTeamInviteStatus,
    removeTeamInvite,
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
    workspaceThemeAccent,
    setWorkspaceThemeAccent,
    workspaceDensity,
    setWorkspaceDensity,
  };

  return (
    <WorkspaceContext.Provider value={value}>
      {children}
    </WorkspaceContext.Provider>
  );
};

export function useWorkspace(): WorkspaceContextValue {
  const ctx = useContext(WorkspaceContext);
  if (!ctx) {
    throw new Error('useWorkspace must be used inside WorkspaceProvider.');
  }
  return ctx;
}
