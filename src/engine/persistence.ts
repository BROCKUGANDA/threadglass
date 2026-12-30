import { sanitizeUntrustedMetadata } from './security';
import type { AlertRule, WorkspaceSnapshotRecord } from './capabilities';
import type {
  AuditEvent,
  EvidenceRecord,
  GraphEdge,
  GraphNode,
  IntegrationConnector,
  PathSpecRule,
  RemediationPlan,
  SimulationScenario,
  TenantWorkspace,
} from './types';

/**
 * Safe localStorage persistence helpers. All reads validate shape and fall back
 * to a caller-provided default; all writes swallow quota/security errors and
 * report success as a boolean.
 */

export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
  length?: number;
  key?(index: number): string | null;
}

export interface StoredEnvelope<T> {
  version: 1;
  savedAt: string;
  data: T;
}

export const STORAGE_KEYS = {
  preferences: 'threadglass_preferences_v1',
  tenants: 'threadglass_tenants_v1',
  tenantSlice: 'threadglass_tenant_slice_v2',
  mitigations: 'threadglass_mitigations_v1',
  watchlist: 'threadglass_watchlist_v1',
  alertRules: 'threadglass_alert_rules_v1',
  alertStatuses: 'threadglass_alert_status_v1',
  snapshots: 'threadglass_snapshots_v1',
  evidence: 'threadglass_evidence_v2',
  auditLogs: 'threadglass_audit_logs_v2',
  onboardingPersona: 'threadglass_onboarding_persona',
  visitedPages: 'threadglass_visited_pages',
  manualChecklist: 'threadglass_manual_checklist',
  teamInvites: 'threadglass_team_invites',
} as const;

export function tenantKey(baseKey: string, tenantId: string): string {
  return `${baseKey}::${String(tenantId).slice(0, 128)}`;
}

const STORAGE_PREFIX = 'threadglass_';

export function resetPersistedWorkspace(storage: StorageLike | null | undefined): string[] {
  const removed: string[] = [];
  if (!storage) return removed;
  const keys = new Set<string>(Object.values(STORAGE_KEYS));
  if (typeof storage.length === 'number' && typeof storage.key === 'function') {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (k && k.startsWith(STORAGE_PREFIX)) keys.add(k);
    }
  }
  for (const key of keys) {
    try {
      storage.removeItem(key);
      removed.push(key);
    } catch {
      // ignore storage restrictions
    }
  }
  return removed;
}

export function writeStoredJson<T>(
  storage: StorageLike | null | undefined,
  key: string,
  data: T,
  now: () => string = () => new Date().toISOString(),
): boolean {
  if (!storage) return false;
  try {
    const envelope: StoredEnvelope<T> = { version: 1, savedAt: now(), data };
    storage.setItem(key, JSON.stringify(envelope));
    return true;
  } catch {
    return false;
  }
}

/**
 * Quota recovery for callers that must not lose a write: when setItem throws
 * (QuotaExceeded) the oldest threadglass_* entries are evicted oldest-first
 * (envelope savedAt order, unparseable entries treated as oldest) and the write
 * is retried, then the target key's own stale copy is dropped before a final
 * attempt. Returns true once the write lands.
 */
export function evictOldestThreadglassKeys(
  storage: StorageLike | null | undefined,
  keepKey?: string,
  maxEvictions = 48,
): string[] {
  const removed: string[] = [];
  if (
    !storage ||
    typeof storage.length !== 'number' ||
    typeof storage.key !== 'function'
  ) {
    return removed;
  }
  const entries: Array<{ key: string; savedAt: string; index: number }> = [];
  for (let i = 0; i < storage.length; i++) {
    const k = storage.key(i);
    if (!k || !k.startsWith(STORAGE_PREFIX) || k === keepKey) continue;
    let savedAt = '';
    try {
      const raw = storage.getItem(k);
      if (raw) {
        const parsed = JSON.parse(raw) as { savedAt?: unknown };
        if (parsed && typeof parsed.savedAt === 'string') savedAt = parsed.savedAt;
      }
    } catch {
      savedAt = '';
    }
    entries.push({ key: k, savedAt, index: i });
  }
  entries.sort((a, b) =>
    a.savedAt < b.savedAt ? -1 : a.savedAt > b.savedAt ? 1 : a.index - b.index,
  );
  for (const entry of entries.slice(0, maxEvictions)) {
    try {
      storage.removeItem(entry.key);
      removed.push(entry.key);
    } catch {
      // ignore storage restrictions
    }
  }
  return removed;
}

export function writeStoredJsonWithRecovery<T>(
  storage: StorageLike | null | undefined,
  key: string,
  data: T,
  now: () => string = () => new Date().toISOString(),
): boolean {
  if (writeStoredJson(storage, key, data, now)) return true;
  // Quota full: evict oldest threadglass_* entries (never the target key yet)
  // and retry until the write lands or nothing older is left to evict.
  for (let round = 0; round < 8; round++) {
    const evicted = evictOldestThreadglassKeys(storage, key);
    if (evicted.length === 0) break;
    if (writeStoredJson(storage, key, data, now)) return true;
  }
  // Still failing: drop the target key's own stale copy, then one last write.
  try {
    storage?.removeItem(key);
  } catch {
    // ignore storage restrictions
  }
  return writeStoredJson(storage, key, data, now);
}

export function readStoredJson<T>(
  storage: StorageLike | null | undefined,
  key: string,
  validate: (value: unknown) => T | null,
  fallback: T,
): T {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as unknown;
    // Accept both versioned envelopes and legacy bare payloads.
    const candidate =
      parsed && typeof parsed === 'object' && 'version' in parsed && 'data' in parsed
        ? (parsed as { data: unknown }).data
        : parsed;
    const valid = validate(candidate);
    return valid === null ? fallback : valid;
  } catch {
    return fallback;
  }
}

export function isValidStringArray(value: unknown, maxItems = 2000): value is string[] {
  return (
    Array.isArray(value) &&
    value.length <= maxItems &&
    value.every((item) => typeof item === 'string' && item.length <= 160)
  );
}

export function validateStringArray(maxItems = 2000): (value: unknown) => string[] | null {
  return (value) => (isValidStringArray(value, maxItems) ? [...value] : null);
}

export interface WorkspacePreferences {
  themeAccent: 'copper' | 'cyan' | 'emerald';
  density: 'comfortable' | 'compact';
  operatorId: string | null;
  activeTenantId: string | null;
}

export const DEFAULT_PREFERENCES: WorkspacePreferences = {
  themeAccent: 'copper',
  density: 'comfortable',
  operatorId: null,
  activeTenantId: null,
};

export function validatePreferences(value: unknown): WorkspacePreferences | null {
  if (!value || typeof value !== 'object') return null;
  const v = value as Record<string, unknown>;
  const themeAccent =
    v.themeAccent === 'cyan' || v.themeAccent === 'emerald' || v.themeAccent === 'copper'
      ? v.themeAccent
      : 'copper';
  const density = v.density === 'compact' ? 'compact' : 'comfortable';
  const operatorId =
    typeof v.operatorId === 'string' && v.operatorId.length > 0 && v.operatorId.length <= 128
      ? v.operatorId
      : null;
  const activeTenantId =
    typeof v.activeTenantId === 'string' &&
    v.activeTenantId.length > 0 &&
    v.activeTenantId.length <= 128
      ? v.activeTenantId
      : null;
  return { themeAccent, density, operatorId, activeTenantId };
}

export function validateAlertStatusMap(
  value: unknown,
): Record<string, 'open' | 'acknowledged' | 'resolved'> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const result: Record<string, 'open' | 'acknowledged' | 'resolved'> = {};
  let count = 0;
  for (const [key, status] of Object.entries(value as Record<string, unknown>)) {
    if (count >= 500) break;
    if (
      key.length <= 160 &&
      (status === 'open' || status === 'acknowledged' || status === 'resolved')
    ) {
      result[key] = status;
      count += 1;
    }
  }
  return result;
}

export function validateAlertRules(value: unknown): AlertRule[] | null {
  if (!Array.isArray(value) || value.length > 100) return null;
  const validMetrics = new Set([
    'critical_findings',
    'failing_pathspecs',
    'degraded_connectors',
    'unowned_identities',
    'expired_grants',
    'mean_risk_score',
  ]);
  const validSeverities = new Set(['critical', 'high', 'medium', 'low']);
  const validChannels = new Set(['slack', 'email', 'webhook', 'pagerduty']); // email accepted for forward compatibility
  const rules: AlertRule[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const r = item as Record<string, unknown>;
    if (
      typeof r.id !== 'string' ||
      typeof r.name !== 'string' ||
      typeof r.metric !== 'string' ||
      !validMetrics.has(r.metric) ||
      typeof r.threshold !== 'number' ||
      !Number.isFinite(r.threshold) ||
      typeof r.severity !== 'string' ||
      !validSeverities.has(r.severity) ||
      typeof r.channel !== 'string' ||
      !validChannels.has(r.channel)
    ) {
      return null;
    }
    rules.push({
      id: r.id.slice(0, 128),
      name: r.name.slice(0, 160),
      metric: r.metric as AlertRule['metric'],
      threshold: r.threshold,
      severity: r.severity as AlertRule['severity'],
      channel: r.channel as AlertRule['channel'],
      enabled: r.enabled !== false,
    });
  }
  return rules;
}

export function validateSnapshots(value: unknown): WorkspaceSnapshotRecord[] | null {
  if (!Array.isArray(value) || value.length > 200) return null;
  const snapshots: WorkspaceSnapshotRecord[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const s = item as Record<string, unknown>;
    if (
      typeof s.id !== 'string' ||
      typeof s.label !== 'string' ||
      typeof s.capturedAt !== 'string' ||
      typeof s.openFindingsCount !== 'number' ||
      typeof s.totalPathSpecs !== 'number'
    ) {
      return null;
    }
    snapshots.push({
      id: s.id.slice(0, 128),
      label: s.label.slice(0, 160),
      capturedAt: s.capturedAt.slice(0, 40),
      nodeCount: Number(s.nodeCount) || 0,
      edgeCount: Number(s.edgeCount) || 0,
      openFindingsCount: Number(s.openFindingsCount) || 0,
      meanRiskScore: Number(s.meanRiskScore) || 0,
      passingPathSpecs: Number(s.passingPathSpecs) || 0,
      totalPathSpecs: Number(s.totalPathSpecs) || 0,
      unownedIdentities: Number(s.unownedIdentities) || 0,
      healthyConnectors: Number(s.healthyConnectors) || 0,
      mitigatedEdgeIds: Array.isArray(s.mitigatedEdgeIds)
        ? s.mitigatedEdgeIds.filter((x): x is string => typeof x === 'string').slice(0, 200)
        : [],
      findingIds: Array.isArray(s.findingIds)
        ? s.findingIds.filter((x): x is string => typeof x === 'string').slice(0, 500)
        : [],
      ruleOutcomes:
        s.ruleOutcomes && typeof s.ruleOutcomes === 'object' && !Array.isArray(s.ruleOutcomes)
          ? Object.fromEntries(
              Object.entries(s.ruleOutcomes as Record<string, unknown>)
                .filter(
                  ([, value]) =>
                    typeof value === 'string' &&
                    ['PASS', 'FAIL', 'INCONCLUSIVE', 'ERROR', 'PENDING'].includes(value),
                )
                .slice(0, 100),
            ) as WorkspaceSnapshotRecord['ruleOutcomes']
          : undefined,
    });
  }
  return snapshots;
}

const EVIDENCE_CATEGORIES = new Set([
  'observation',
  'pathspec_run',
  'simulation',
  'remediation',
  'report',
]);
const CONFIDENCE_LEVELS = new Set(['confirmed', 'inferred', 'simulated']);

export function validateEvidenceRecords(value: unknown): EvidenceRecord[] | null {
  if (!Array.isArray(value) || value.length > 500) return null;
  const records: EvidenceRecord[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const r = item as Record<string, unknown>;
    if (
      typeof r.id !== 'string' ||
      typeof r.category !== 'string' ||
      !EVIDENCE_CATEGORIES.has(r.category) ||
      typeof r.sourceSystem !== 'string' ||
      typeof r.sourceObjectId !== 'string' ||
      typeof r.summary !== 'string' ||
      typeof r.hash !== 'string' ||
      typeof r.prevHash !== 'string' ||
      typeof r.collectedAt !== 'string' ||
      typeof r.relatedEntityId !== 'string'
    ) {
      return null;
    }
    records.push({
      id: r.id.slice(0, 128),
      category: r.category as EvidenceRecord['category'],
      sourceSystem: r.sourceSystem.slice(0, 120),
      sourceObjectId: r.sourceObjectId.slice(0, 200),
      snapshotId: typeof r.snapshotId === 'string' ? r.snapshotId.slice(0, 128) : 'unknown',
      collectedAt: r.collectedAt.slice(0, 40),
      observedAt:
        typeof r.observedAt === 'string' ? r.observedAt.slice(0, 40) : r.collectedAt.slice(0, 40),
      normalizationVersion:
        typeof r.normalizationVersion === 'string'
          ? r.normalizationVersion.slice(0, 40)
          : 'norm.v2.4',
      hash: r.hash.slice(0, 128),
      prevHash: r.prevHash.slice(0, 128),
      redactionStatus: r.redactionStatus === 'redacted' ? 'redacted' : 'clean',
      confidence: (typeof r.confidence === 'string' && CONFIDENCE_LEVELS.has(r.confidence)
        ? r.confidence
        : 'simulated') as EvidenceRecord['confidence'],
      summary: r.summary.slice(0, 2000),
      relatedEntityId: r.relatedEntityId.slice(0, 128),
      associatedFindingId:
        typeof r.associatedFindingId === 'string'
          ? r.associatedFindingId.slice(0, 128)
          : undefined,
      associatedExecutionId:
        typeof r.associatedExecutionId === 'string'
          ? r.associatedExecutionId.slice(0, 128)
          : undefined,
      chainPayload:
        typeof r.chainPayload === 'string' ? r.chainPayload.slice(0, 2000) : undefined,
    });
  }
  return records;
}

const AUDIT_ROLES = new Set([
  'owner',
  'ciso',
  'analyst',
  'engineer',
  'integration_admin',
  'auditor',
  'observer',
]);

export function validateAuditEvents(value: unknown): AuditEvent[] | null {
  if (!Array.isArray(value) || value.length > 500) return null;
  const events: AuditEvent[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const e = item as Record<string, unknown>;
    if (
      typeof e.id !== 'string' ||
      typeof e.actor !== 'string' ||
      typeof e.role !== 'string' ||
      !AUDIT_ROLES.has(e.role) ||
      typeof e.action !== 'string' ||
      typeof e.targetType !== 'string' ||
      typeof e.targetId !== 'string' ||
      typeof e.timestamp !== 'string' ||
      typeof e.hash !== 'string' ||
      typeof e.prevHash !== 'string' ||
      typeof e.details !== 'string'
    ) {
      return null;
    }
    events.push({
      id: e.id.slice(0, 128),
      actor: e.actor.slice(0, 160),
      role: e.role as AuditEvent['role'],
      action: e.action.slice(0, 160),
      targetType: e.targetType.slice(0, 80),
      targetId: e.targetId.slice(0, 160),
      timestamp: e.timestamp.slice(0, 40),
      hash: e.hash.slice(0, 128),
      prevHash: e.prevHash.slice(0, 128),
      details: e.details.slice(0, 2000),
      chainPayload: typeof e.chainPayload === 'string' ? e.chainPayload.slice(0, 2000) : undefined,
    });
  }
  return events;
}

const ENVIRONMENTS = new Set(['production', 'staging', 'development']);
const EDGE_TYPES = new Set([
  'OWNS',
  'AUTHENTICATES_TO',
  'DELEGATES_TO',
  'ASSUMES_ROLE',
  'CONNECTS_TO',
  'INVOKES',
  'READS',
  'WRITES',
  'ADMINISTERS',
  'CONTAINS',
  'TRUSTS',
  'CAN_ACCESS',
  'SPAWNED_BY',
]);

const asString = (v: unknown, max = 200): string =>
  typeof v === 'string' ? v.slice(0, max) : '';
const asStringArray = (v: unknown, maxItems = 200, maxLen = 200): string[] =>
  Array.isArray(v)
    ? v
        .filter((x): x is string => typeof x === 'string')
        .map((x) => x.slice(0, maxLen))
        .slice(0, maxItems)
    : [];

export function validateTenants(value: unknown): TenantWorkspace[] | null {
  if (!Array.isArray(value) || value.length > 50) return null;
  const tenants: TenantWorkspace[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const t = item as Record<string, unknown>;
    if (typeof t.id !== 'string' || !/^[a-zA-Z0-9_-]{1,128}$/.test(t.id)) return null;
    if (typeof t.name !== 'string' || t.name.trim().length < 1) return null;
    const plan =
      t.plan === 'foundation' || t.plan === 'professional' || t.plan === 'enterprise'
        ? t.plan
        : 'foundation';
    tenants.push({
      id: t.id,
      name: t.name.slice(0, 120),
      slug: asString(t.slug, 80) || t.id.toLowerCase(),
      plan,
      isDemo: t.isDemo !== false,
      retentionDays: Number.isFinite(Number(t.retentionDays))
        ? Math.min(3650, Math.max(7, Number(t.retentionDays)))
        : 365,
      aiEnabled: t.aiEnabled !== false,
      lastSyncAt: asString(t.lastSyncAt, 40) || new Date().toISOString(),
      snapshotId: asString(t.snapshotId, 128) || `snap-${t.id.slice(0, 16)}`,
    });
  }
  return tenants;
}

export function validateGraphNodes(value: unknown): GraphNode[] | null {
  if (!Array.isArray(value) || value.length > 500) return null;
  const nodes: GraphNode[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const n = item as Record<string, unknown>;
    if (typeof n.id !== 'string' || n.id.length < 1 || n.id.length > 128) return null;
    if (n.kind !== 'identity' && n.kind !== 'resource') return null;
    if (typeof n.displayName !== 'string' || typeof n.category !== 'string') return null;
    nodes.push({
      id: n.id,
      kind: n.kind,
      displayName: sanitizeUntrustedMetadata(String(n.displayName).slice(0, 160), 160) || String(n.displayName).slice(0, 160),
      category: n.category as GraphNode['category'],
      provider: asString(n.provider, 100),
      externalId: asString(n.externalId, 160),
      owner: typeof n.owner === 'string' ? n.owner.slice(0, 120) : null,
      environment: (ENVIRONMENTS.has(String(n.environment))
        ? n.environment
        : 'production') as GraphNode['environment'],
      accountState: (['active', 'stale', 'suspended', 'orphaned'].includes(String(n.accountState))
        ? n.accountState
        : 'active') as GraphNode['accountState'],
      privilegeLevel: (['admin', 'elevated', 'standard', 'read_only'].includes(
        String(n.privilegeLevel),
      )
        ? n.privilegeLevel
        : 'standard') as GraphNode['privilegeLevel'],
      sensitivity: ['critical', 'high', 'moderate', 'internal'].includes(String(n.sensitivity))
        ? (n.sensitivity as GraphNode['sensitivity'])
        : undefined,
      permissions: asStringArray(n.permissions, 100),
      applications: asStringArray(n.applications, 50, 100),
      credentialMeta: typeof n.credentialMeta === 'string' ? n.credentialMeta.slice(0, 200) : undefined,
      lastObservedAt: asString(n.lastObservedAt, 40),
      lastActivityAt: typeof n.lastActivityAt === 'string' ? n.lastActivityAt.slice(0, 40) : null,
      evidenceIds: asStringArray(n.evidenceIds, 100),
      riskIndicators: asStringArray(n.riskIndicators, 50),
      isSyntheticDemo: n.isSyntheticDemo !== false,
    });
  }
  return nodes;
}

export function validateGraphEdges(value: unknown): GraphEdge[] | null {
  if (!Array.isArray(value) || value.length > 1200) return null;
  const edges: GraphEdge[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const e = item as Record<string, unknown>;
    if (typeof e.id !== 'string' || e.id.length < 1 || e.id.length > 128) return null;
    if (typeof e.source !== 'string' || typeof e.target !== 'string') return null;
    if (!EDGE_TYPES.has(String(e.type))) return null;
    edges.push({
      id: e.id,
      source: e.source.slice(0, 128),
      target: e.target.slice(0, 128),
      type: e.type as GraphEdge['type'],
      permissionScope: asString(e.permissionScope, 200),
      environment: (ENVIRONMENTS.has(String(e.environment))
        ? e.environment
        : 'production') as GraphEdge['environment'],
      evidenceId: typeof e.evidenceId === 'string' ? e.evidenceId.slice(0, 128) : null,
      createdAt: asString(e.createdAt, 40),
      expiresAt: typeof e.expiresAt === 'string' ? e.expiresAt.slice(0, 40) : null,
      lastObservedAt: asString(e.lastObservedAt, 40),
      owner: typeof e.owner === 'string' ? e.owner.slice(0, 120) : null,
      confidence: (['confirmed', 'inferred', 'simulated'].includes(String(e.confidence))
        ? e.confidence
        : 'inferred') as GraphEdge['confidence'],
      sourceSystem: asString(e.sourceSystem, 100),
      isDirect: e.isDirect !== false,
      isExpired: e.isExpired === true ? true : undefined,
      isLegitimateRequired: e.isLegitimateRequired === true ? true : undefined,
    });
  }
  return edges;
}

export function validatePathSpecRules(value: unknown): PathSpecRule[] | null {
  if (!Array.isArray(value) || value.length > 100) return null;
  const rules: PathSpecRule[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const r = item as Record<string, unknown>;
    const subject = r.subject as Record<string, unknown> | undefined;
    const target = r.target as Record<string, unknown> | undefined;
    const condition = r.condition as Record<string, unknown> | undefined;
    const verification = r.verification as Record<string, unknown> | undefined;
    if (
      typeof r.id !== 'string' ||
      typeof r.name !== 'string' ||
      typeof r.yaml !== 'string' ||
      !subject ||
      typeof subject.identity !== 'string' ||
      !target ||
      typeof target.resource !== 'string' ||
      !condition ||
      (condition.type !== 'unreachable' && condition.type !== 'reachable')
    ) {
      return null;
    }
    rules.push({
      id: r.id.slice(0, 128),
      name: r.name.slice(0, 140),
      version: Number.isFinite(Number(r.version)) ? Math.max(1, Number(r.version)) : 1,
      description: asString(r.description, 400),
      subject: { identity: subject.identity.slice(0, 128) },
      target: { resource: target.resource.slice(0, 128) },
      condition: {
        type: condition.type,
        maximum_hops: Math.min(12, Math.max(1, Number(condition.maximum_hops) || 1)),
        environment: (['production', 'staging', 'development', 'all'].includes(
          String(condition.environment),
        )
          ? condition.environment
          : 'production') as PathSpecRule['condition']['environment'],
      },
      verification: {
        require_evidence: verification?.require_evidence !== false,
        include_indirect_access: verification?.include_indirect_access !== false,
      },
      severity: (['critical', 'high', 'medium', 'low'].includes(String(r.severity))
        ? r.severity
        : 'high') as PathSpecRule['severity'],
      enabled: r.enabled !== false,
      yaml: r.yaml.slice(0, 16000),
    });
  }
  return rules;
}

export function validateScenarios(value: unknown): SimulationScenario[] | null {
  if (!Array.isArray(value) || value.length > 200) return null;
  const list: SimulationScenario[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const s = item as Record<string, unknown>;
    if (typeof s.id !== 'string' || typeof s.name !== 'string' || typeof s.compromisedId !== 'string') {
      return null;
    }
    list.push({
      id: s.id.slice(0, 128),
      name: s.name.slice(0, 160),
      compromisedId: s.compromisedId.slice(0, 128),
      scenarioType: asString(s.scenarioType, 80) as SimulationScenario['scenarioType'],
      maxHops: Math.min(12, Math.max(1, Number(s.maxHops) || 5)),
      mitigatedEdgeIds: asStringArray(s.mitigatedEdgeIds, 100, 128),
      createdAt: asString(s.createdAt, 40),
    });
  }
  return list;
}

export function validateRemediations(value: unknown): RemediationPlan[] | null {
  if (!Array.isArray(value) || value.length > 200) return null;
  const list: RemediationPlan[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const r = item as Record<string, unknown>;
    if (typeof r.id !== 'string' || typeof r.title !== 'string' || typeof r.targetEdgeId !== 'string') {
      return null;
    }
    list.push({
      id: r.id.slice(0, 128),
      findingId: asString(r.findingId, 128),
      ruleId: typeof r.ruleId === 'string' ? r.ruleId.slice(0, 128) : undefined,
      title: r.title.slice(0, 160),
      affectedIdentityId: asString(r.affectedIdentityId, 128),
      targetEdgeId: r.targetEdgeId.slice(0, 128),
      currentPermission: asString(r.currentPermission, 200),
      proposedPermission: asString(r.proposedPermission, 200),
      proposedAction: (['remove_edge', 'restrict_scope', 'expire_grant', 'enforce_mfa'].includes(
        String(r.proposedAction),
      )
        ? r.proposedAction
        : 'remove_edge') as RemediationPlan['proposedAction'],
      businessJustification: asString(r.businessJustification, 1000),
      riskReductionEstimate: Number(r.riskReductionEstimate) || 0,
      status: (['proposed', 'simulated', 'in_review', 'approved', 'applied_sim', 'verified', 'rolled_back'].includes(
        String(r.status),
      )
        ? r.status
        : 'proposed') as RemediationPlan['status'],
      proposedBy: asString(r.proposedBy, 128),
      approvedBy: typeof r.approvedBy === 'string' ? r.approvedBy.slice(0, 128) : null,
      approvalExpiresAt: asString(r.approvalExpiresAt, 40),
      idempotencyKey: asString(r.idempotencyKey, 128),
      rollbackInstructions: asString(r.rollbackInstructions, 1000),
      beforePathCount: Number(r.beforePathCount) || 0,
      afterPathCount: Number(r.afterPathCount) || 0,
      preservationChecks: Array.isArray(r.preservationChecks)
        ? (r.preservationChecks as unknown[])
            .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
            .map((c) => ({
              ruleId: asString(c.ruleId, 128),
              ruleName: asString(c.ruleName, 160),
              passed: c.passed === true,
            }))
            .slice(0, 50)
        : [],
      createdAt: asString(r.createdAt, 40),
      updatedAt: asString(r.updatedAt, 40),
    });
  }
  return list;
}

export function validateIntegrations(value: unknown): IntegrationConnector[] | null {
  if (!Array.isArray(value) || value.length > 100) return null;
  const list: IntegrationConnector[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object') return null;
    const c = item as Record<string, unknown>;
    if (typeof c.id !== 'string' || typeof c.name !== 'string') return null;
    list.push({
      id: c.id.slice(0, 128),
      name: c.name.slice(0, 160),
      category: asString(c.category, 80) as IntegrationConnector['category'],
      status: (['connected', 'degraded', 'disconnected'].includes(String(c.status))
        ? c.status
        : 'disconnected') as IntegrationConnector['status'],
      requiredPermissions: asStringArray(c.requiredPermissions, 50),
      availableScopes: asStringArray(c.availableScopes, 50),
      lastSyncAt: typeof c.lastSyncAt === 'string' ? c.lastSyncAt.slice(0, 40) : null,
      coveragePct: Math.min(100, Math.max(0, Number(c.coveragePct) || 0)),
      errorMessage: typeof c.errorMessage === 'string' ? c.errorMessage.slice(0, 500) : null,
      recordsSynced: Number(c.recordsSynced) || 0,
      isDemoAdapter: c.isDemoAdapter !== false,
    });
  }
  return list;
}

export interface PersistedTenantSlice {
  nodes?: GraphNode[];
  edges?: GraphEdge[];
  rules?: PathSpecRule[];
  scenarios?: SimulationScenario[];
  remediations?: RemediationPlan[];
  integrations?: IntegrationConnector[];
  mitigatedEdgeIds?: string[];
  alertRules?: AlertRule[];
  alertStatusMap?: Record<string, 'open' | 'acknowledged' | 'resolved'>;
  watchlistedNodeIds?: string[];
  snapshots?: WorkspaceSnapshotRecord[];
  evidence?: EvidenceRecord[];
  auditLogs?: AuditEvent[];
}

/**
 * Validates a per-tenant workspace slice field-by-field: valid fields are
 * restored, invalid/missing fields fall back to caller defaults rather than
 * discarding the entire workspace.
 */
export function validateTenantSlice(value: unknown): PersistedTenantSlice | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const slice: PersistedTenantSlice = {};
  const nodes = validateGraphNodes(v.nodes);
  if (nodes) slice.nodes = nodes;
  const edges = validateGraphEdges(v.edges);
  if (edges) slice.edges = edges;
  const rules = validatePathSpecRules(v.rules);
  if (rules) slice.rules = rules;
  const scenarios = validateScenarios(v.scenarios);
  if (scenarios) slice.scenarios = scenarios;
  const remediations = validateRemediations(v.remediations);
  if (remediations) slice.remediations = remediations;
  const integrations = validateIntegrations(v.integrations);
  if (integrations) slice.integrations = integrations;
  const mitigations = validateStringArray(200)(v.mitigatedEdgeIds);
  if (mitigations) slice.mitigatedEdgeIds = mitigations;
  const alertRules = validateAlertRules(v.alertRules);
  if (alertRules) slice.alertRules = alertRules;
  const alertStatusMap = validateAlertStatusMap(v.alertStatusMap);
  if (alertStatusMap) slice.alertStatusMap = alertStatusMap;
  const watchlist = validateStringArray(500)(v.watchlistedNodeIds);
  if (watchlist) slice.watchlistedNodeIds = watchlist;
  const snapshots = validateSnapshots(v.snapshots);
  if (snapshots) slice.snapshots = snapshots;
  const evidence = validateEvidenceRecords(v.evidence);
  if (evidence) slice.evidence = evidence;
  const auditLogs = validateAuditEvents(v.auditLogs);
  if (auditLogs) slice.auditLogs = auditLogs;
  return slice;
}

export function browserStorage(): StorageLike | null {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}
