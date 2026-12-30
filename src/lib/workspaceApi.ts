/**
 * Workspace cloud persistence client.
 *
 * Every cloud read/write is mediated by the THREADGLASS API using the
 * HttpOnly session cookie; the browser never talks to a database directly.
 */
import type { AuthUser } from './authClient';
import { apiRequest as sharedApiRequest } from './apiClient';
import {
  AuditEvent,
  EvidenceRecord,
  PathSpecRule,
  RemediationPlan,
  SimulationScenario,
  TenantRole,
  TenantWorkspace,
} from '../engine/types';
import { parseAndValidatePathSpecYaml } from '../engine/pathspec';

async function apiRequest<T>(path: string, options: RequestInit = {}): Promise<T> {
  let body: unknown;
  if (typeof options.body === 'string') {
    try {
      body = JSON.parse(options.body);
    } catch {
      body = options.body;
    }
  }
  return sharedApiRequest<T>(path, {
    method: options.method ?? 'GET',
    body,
    headers: (options.headers as Record<string, string> | undefined) ?? undefined,
    timeoutMs: 30_000,
  });
}

export async function bootstrapUserAndDefaultTenant(
  _user: AuthUser,
  orgName = 'NORTHSTAR INDUSTRIES',
): Promise<TenantWorkspace | null> {
  try {
    const data = await apiRequest<{ tenant: TenantWorkspace }>('/api/v1/tenants', {
      method: 'POST',
      body: JSON.stringify({ name: orgName.slice(0, 120) }),
    });
    return data.tenant;
  } catch (error) {
    if ((error as { status?: number }).status === 403) return null;
    throw error;
  }
}

export async function createCustomTenant(
  _user: AuthUser,
  orgName: string,
  _plan: TenantWorkspace['plan'],
): Promise<TenantWorkspace | null> {
  const data = await apiRequest<{ tenant: TenantWorkspace }>('/api/v1/tenants', {
    method: 'POST',
    body: JSON.stringify({ name: orgName.slice(0, 120) }),
  });
  return data.tenant;
}

export async function loadUserTenants(_uid: string): Promise<TenantWorkspace[]> {
  try {
    const data = await apiRequest<{ tenants: TenantWorkspace[] }>('/api/v1/me/tenants');
    return Array.isArray(data.tenants) ? data.tenants : [];
  } catch (error) {
    console.warn('[tg-cloud-tenants]', error instanceof Error ? error.message : String(error));
    return [];
  }
}

export async function savePathSpecRuleToCloud(
  tenantId: string,
  _uid: string,
  rule: PathSpecRule,
  lastOutcome: 'PASS' | 'FAIL' | 'INCONCLUSIVE' | 'ERROR' | 'PENDING',
): Promise<void> {
  await apiRequest('/api/v1/pathspec/rules', {
    method: 'POST',
    body: JSON.stringify({
      tenantId,
      id: rule.id,
      name: rule.name.slice(0, 140),
      yaml: rule.yaml.slice(0, 16000),
      subjectId: rule.subject.identity.slice(0, 128),
      targetId: rule.target.resource.slice(0, 128),
      maxHops: rule.condition.maximum_hops,
      environment: rule.condition.environment,
      severity: rule.severity,
      enabled: rule.enabled,
      version: rule.version,
      lastOutcome,
    }),
  });
}

export async function saveSimulationToCloud(
  tenantId: string,
  _uid: string,
  sim: SimulationScenario,
  reachableCount: number,
  criticalCount: number,
): Promise<void> {
  await apiRequest(`/api/v1/workspace/${encodeURIComponent(tenantId)}/simulations`, {
    method: 'POST',
    body: JSON.stringify({
      id: sim.id,
      name: sim.name.slice(0, 140),
      compromisedId: sim.compromisedId.slice(0, 128),
      scenarioType: sim.scenarioType.slice(0, 80),
      reachableCount: Math.max(0, Math.min(100_000, Math.round(reachableCount))),
      criticalCount: Math.max(0, Math.min(100_000, Math.round(criticalCount))),
      maxHops: Math.min(16, Math.max(1, Math.round(sim.maxHops))),
      mitigatedEdgeIds: sim.mitigatedEdgeIds.slice(0, 50),
    }),
  });
}

export async function saveRemediationToCloud(
  tenantId: string,
  _uid: string,
  rem: RemediationPlan,
): Promise<void> {
  await apiRequest(`/api/v1/workspace/${encodeURIComponent(tenantId)}/remediations`, {
    method: 'POST',
    body: JSON.stringify({
      id: rem.id,
      findingId: rem.findingId.slice(0, 128),
      title: rem.title.slice(0, 160),
      targetEdgeId: rem.targetEdgeId.slice(0, 128),
      proposedAction: rem.proposedAction,
      status: rem.status === 'proposed' || rem.status === 'simulated' ? rem.status : 'proposed',
      idempotencyKey: rem.idempotencyKey.slice(0, 128),
      rollbackPlan: rem.rollbackInstructions.slice(0, 1000),
      beforePathCount: rem.beforePathCount,
      afterPathCount: rem.afterPathCount,
      preservationPassed: rem.preservationChecks.every((c) => c.passed),
    }),
  });
}

export async function appendAuditAndEvidenceToCloud(
  tenantId: string,
  _uid: string,
  _role: TenantRole,
  action: string,
  targetType: string,
  targetId: string,
  summary: string,
  category: EvidenceRecord['category'] = 'remediation',
): Promise<void> {
  await apiRequest('/api/v1/audit/append', {
    method: 'POST',
    body: JSON.stringify({
      tenantId,
      action,
      targetType,
      targetId,
      summary,
      category,
    }),
  });
}

export interface RemediationCloudTransition {
  status: RemediationPlan['status'];
  approvedByUid?: string;
  beforePathCount?: number;
  afterPathCount?: number;
  preservationPassed?: boolean;
}

export async function updateRemediationTransitionInCloud(
  tenantId: string,
  remId: string,
  transition: RemediationCloudTransition,
): Promise<void> {
  const fields: Record<string, unknown> = {
    status: transition.status,
  };
  if (transition.approvedByUid !== undefined) fields.approvedByUid = transition.approvedByUid.slice(0, 128);
  if (transition.beforePathCount !== undefined) {
    fields.beforePathCount = Math.max(0, Math.min(10000, Math.round(transition.beforePathCount)));
  }
  if (transition.afterPathCount !== undefined) {
    fields.afterPathCount = Math.max(0, Math.min(10000, Math.round(transition.afterPathCount)));
  }
  if (transition.preservationPassed !== undefined) {
    fields.preservationPassed = Boolean(transition.preservationPassed);
  }
  await apiRequest(
    `/api/v1/workspace/${encodeURIComponent(tenantId)}/remediations/${encodeURIComponent(remId)}`,
    {
      method: 'PATCH',
      body: JSON.stringify(fields),
    },
  );
}

export async function updateTenantSettingsInCloud(
  tenantId: string,
  updates: { name?: string; plan?: TenantWorkspace['plan']; retentionDays?: number; aiEnabled?: boolean },
): Promise<void> {
  const payload: Record<string, unknown> = {};
  if (updates.name !== undefined) payload.name = updates.name.slice(0, 120);
  if (updates.retentionDays !== undefined) payload.retentionDays = Math.round(updates.retentionDays);
  if (updates.aiEnabled !== undefined) payload.aiEnabled = Boolean(updates.aiEnabled);
  // Plan changes are intentionally not accepted here: they are server-managed
  // through Paystack billing or a platform-admin override.
  if (Object.keys(payload).length === 0) return;
  await apiRequest(`/api/v1/tenants/${encodeURIComponent(tenantId)}/settings`, {
    method: 'PATCH',
    body: JSON.stringify(payload),
  });
}

export interface CloudTenantHydration {
  rules: PathSpecRule[];
  simulations: SimulationScenario[];
  remediations: RemediationPlan[];
  evidence: EvidenceRecord[];
  auditLogs: AuditEvent[];
}

function cloudTimestampToIso(value: unknown): string {
  if (typeof value === 'string' && value) {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? new Date(parsed).toISOString() : new Date().toISOString();
  }
  if (value && typeof value === 'object' && typeof (value as { toDate?: () => Date }).toDate === 'function') {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  return new Date().toISOString();
}

/**
 * Reads previously saved workspace records for a tenant so signed-in users can
 * hydrate rules, simulations, remediation drafts, and vault history after
 * sign-in or tenant switch instead of cloud writes being write-only.
 */
export async function loadTenantCloudWorkspace(
  tenantId: string,
): Promise<CloudTenantHydration> {
  const empty: CloudTenantHydration = {
    rules: [],
    simulations: [],
    remediations: [],
    evidence: [],
    auditLogs: [],
  };
  let raw: {
    rules?: Array<Record<string, unknown>>;
    simulations?: Array<Record<string, unknown>>;
    remediations?: Array<Record<string, unknown>>;
    evidence?: Array<Record<string, unknown>>;
    auditLogs?: Array<Record<string, unknown>>;
  };
  try {
    raw = await apiRequest(`/api/v1/workspace/${encodeURIComponent(tenantId)}/hydrate`);
  } catch (error) {
    console.warn(
      '[tg-cloud-hydration]',
      error instanceof Error ? error.message : String(error),
    );
    return empty;
  }
  const rawRules = Array.isArray(raw.rules) ? raw.rules : [];
  const rawSims = Array.isArray(raw.simulations) ? raw.simulations : [];
  const rawRems = Array.isArray(raw.remediations) ? raw.remediations : [];
  const rawEvidence = Array.isArray(raw.evidence) ? raw.evidence : [];
  const rawAudit = Array.isArray(raw.auditLogs) ? raw.auditLogs : [];

  const rules: PathSpecRule[] = [];
  for (const r of rawRules) {
    if (typeof r.yaml !== 'string') continue;
    const parsed = parseAndValidatePathSpecYaml(r.yaml);
    if (parsed.valid && parsed.rule) rules.push(parsed.rule);
  }

  const simulations: SimulationScenario[] = rawSims
    .filter((s) => typeof s.id === 'string' && typeof s.compromisedId === 'string')
    .map((s) => ({
      id: String(s.id),
      name: String(s.name ?? 'Cloud Scenario').slice(0, 140),
      compromisedId: String(s.compromisedId),
      scenarioType: String(s.scenarioType ?? 'ai_agent_compromised') as SimulationScenario['scenarioType'],
      maxHops: Math.min(12, Math.max(1, Number(s.maxHops) || 5)),
      mitigatedEdgeIds: Array.isArray(s.mitigatedEdgeIds)
        ? s.mitigatedEdgeIds.filter((x): x is string => typeof x === 'string').slice(0, 50)
        : [],
      createdAt: cloudTimestampToIso(s.createdAt),
    }));

  const remediations: RemediationPlan[] = rawRems
    .filter((r) => typeof r.id === 'string' && typeof r.title === 'string')
    .map((r) => {
      const created = cloudTimestampToIso(r.createdAt);
      return {
        id: String(r.id).slice(0, 128),
        findingId: String(r.findingId ?? '').slice(0, 128),
        title: String(r.title).slice(0, 160),
        affectedIdentityId: '',
        targetEdgeId: String(r.targetEdgeId ?? '').slice(0, 128),
        currentPermission: 'Cloud-saved permission scope',
        proposedPermission: String(r.proposedAction ?? 'restrict_scope'),
        proposedAction: (['remove_edge', 'restrict_scope', 'expire_grant', 'enforce_mfa'].includes(
          String(r.proposedAction),
        )
          ? r.proposedAction
          : 'remove_edge') as RemediationPlan['proposedAction'],
        businessJustification: 'Hydrated from cloud remediation record.',
        riskReductionEstimate: 0,
        status: (['proposed', 'simulated', 'in_review', 'approved', 'applied_sim', 'verified', 'rolled_back'].includes(
          String(r.status),
        )
          ? r.status
          : 'proposed') as RemediationPlan['status'],
        proposedBy: String(r.proposedBy ?? 'cloud-operator').slice(0, 128),
        approvedBy: typeof r.approvedBy === 'string' ? r.approvedBy.slice(0, 128) : null,
        approvalExpiresAt: new Date(Date.parse(created) + 7 * 86400_000).toISOString(),
        idempotencyKey: String(r.idempotencyKey ?? `idem-${r.id}`).slice(0, 128),
        rollbackInstructions: String(r.rollbackPlan ?? 'Restore original permission in source IAM.').slice(0, 1000),
        beforePathCount: Number(r.beforePathCount) || 0,
        afterPathCount: Number(r.afterPathCount) || 0,
        preservationChecks: [],
        createdAt: created,
        updatedAt: cloudTimestampToIso(r.updatedAt),
      };
    });

  const evidence: EvidenceRecord[] = rawEvidence
    .filter((e) => typeof e.id === 'string' && typeof e.hash === 'string')
    .map((e) => {
      const created = cloudTimestampToIso(e.createdAt);
      // Preserve server-stored canonical fields verbatim so the cloud hash
      // chain verifies with evidenceChainPayload (no field rewrites).
      return {
        id: String(e.id).slice(0, 128),
        category: (['observation', 'pathspec_run', 'simulation', 'remediation', 'report'].includes(
          String(e.category),
        )
          ? e.category
          : 'observation') as EvidenceRecord['category'],
        sourceSystem: String(e.sourceSystem ?? 'Cloud Workspace').slice(0, 120),
        sourceObjectId: String(e.sourceObjectId ?? e.relatedEntityId ?? e.id).slice(0, 200),
        snapshotId: typeof e.snapshotId === 'string' ? e.snapshotId : 'cloud',
        collectedAt: typeof e.collectedAt === 'string' ? e.collectedAt : created,
        observedAt: typeof e.observedAt === 'string' ? e.observedAt : created,
        normalizationVersion:
          typeof e.normalizationVersion === 'string' ? e.normalizationVersion : 'cloud.v1',
        hash: String(e.hash).slice(0, 128),
        prevHash: String(e.prevHash ?? 'GENESIS').slice(0, 128),
        redactionStatus: (['clean', 'redacted', 'failed'].includes(String(e.redactionStatus))
          ? e.redactionStatus
          : 'clean') as EvidenceRecord['redactionStatus'],
        confidence: (['confirmed', 'inferred', 'simulated'].includes(String(e.confidence))
          ? e.confidence
          : 'confirmed') as EvidenceRecord['confidence'],
        summary: String(e.summary ?? '').slice(0, 2000),
        relatedEntityId: String(e.relatedEntityId ?? '').slice(0, 128),
      };
    });

  const auditLogs: AuditEvent[] = rawAudit
    .filter((a) => typeof a.id === 'string' && typeof a.hash === 'string')
    .map((a) => {
      const rawAction = String(a.action ?? 'event');
      const colonIdx = rawAction.indexOf(':');
      const rolePrefix = colonIdx > 0 ? rawAction.slice(0, colonIdx) : '';
      const validRoles = new Set([
        'owner',
        'ciso',
        'analyst',
        'engineer',
        'integration_admin',
        'auditor',
        'observer',
        'observer',
      ]);
      const storedRole = typeof a.role === 'string' && validRoles.has(a.role) ? a.role : null;
      // Preserve canonical fields verbatim when the server provided them so
      // auditChainPayload recomputation matches the server digest.
      const action = storedRole ? rawAction : colonIdx > 0 ? rawAction.slice(colonIdx + 1) : rawAction;
      const role = storedRole ?? (validRoles.has(rolePrefix) ? rolePrefix : 'integration_admin');
      const created = cloudTimestampToIso(a.createdAt ?? a.timestamp);
      return {
        id: String(a.id).slice(0, 128),
        actor: String(a.actor ?? a.actorUid ?? 'Cloud Operator').slice(0, 160),
        role: role as AuditEvent['role'],
        action: action.slice(0, 160),
        targetType: String(a.targetType ?? 'record').slice(0, 80),
        targetId: String(a.targetId ?? '').slice(0, 160),
        timestamp: typeof a.timestamp === 'string' && a.timestamp ? a.timestamp : created,
        hash: String(a.hash).slice(0, 128),
        prevHash: String(a.prevHash ?? 'GENESIS').slice(0, 128),
        details:
          typeof a.details === 'string' && a.details
            ? a.details.slice(0, 1000)
            : `Cloud audit event (${action}).`,
      };
    });

  return { rules, simulations, remediations, evidence, auditLogs };
}

export interface CloudInviteRecord {
  id: string;
  email: string;
  role: TenantRole;
  status: 'pending' | 'accepted';
  invitedAt: string;
  expiresAt?: string;
  tenantId: string;
  inviteUrl?: string;
}

export async function createInviteInCloud(
  tenantId: string,
  email: string,
  role: TenantRole,
): Promise<CloudInviteRecord> {
  const data = await apiRequest<{
    invite: { id: string; email: string; role: TenantRole; status: 'pending'; invitedAt: string; expiresAt: string };
    inviteUrl: string;
  }>(`/api/v1/tenants/${encodeURIComponent(tenantId)}/invites`, {
    method: 'POST',
    body: JSON.stringify({ email, role }),
  });
  return {
    ...data.invite,
    tenantId,
    inviteUrl: data.inviteUrl,
  };
}

export async function listInvitesInCloud(tenantId: string): Promise<CloudInviteRecord[]> {
  try {
    const data = await apiRequest<{ invites: Omit<CloudInviteRecord, 'tenantId'>[] }>(
      `/api/v1/tenants/${encodeURIComponent(tenantId)}/invites`,
    );
    return (data.invites ?? []).map((invite) => ({ ...invite, tenantId }));
  } catch {
    return [];
  }
}

export async function revokeInviteInCloud(tenantId: string, inviteId: string): Promise<void> {
  await apiRequest(
    `/api/v1/tenants/${encodeURIComponent(tenantId)}/invites/${encodeURIComponent(inviteId)}/revoke`,
    { method: 'POST', body: '{}' },
  );
}

export interface InviteAcceptanceResult {
  accepted: boolean;
  tenantId: string;
  role: TenantRole;
  tenant?: TenantWorkspace;
}

export async function acceptInviteToken(token: string): Promise<InviteAcceptanceResult> {
  return apiRequest<InviteAcceptanceResult>('/api/v1/invites/accept', {
    method: 'POST',
    body: JSON.stringify({ token }),
  });
}

export async function updateTenantPlanAsAdmin(
  tenantId: string,
  plan: TenantWorkspace['plan'],
): Promise<void> {
  await apiRequest(`/api/v1/tenants/${encodeURIComponent(tenantId)}/plan`, {
    method: 'POST',
    body: JSON.stringify({ plan }),
  });
}

// --- Member management ----------------------------------------------------

export interface TenantMemberRecord {
  uid: string;
  role: TenantRole;
  status: string;
  displayName: string;
  email: string | null;
  createdAt: string | null;
}

export async function listTenantMembers(tenantId: string): Promise<{
  members: TenantMemberRecord[];
  callerUid: string;
  callerRole: string;
}> {
  return apiRequest(`/api/v1/tenants/${encodeURIComponent(tenantId)}/members`);
}

export async function updateTenantMemberRole(
  tenantId: string,
  uid: string,
  role: TenantRole,
): Promise<void> {
  await apiRequest(
    `/api/v1/tenants/${encodeURIComponent(tenantId)}/members/${encodeURIComponent(uid)}`,
    { method: 'PATCH', body: JSON.stringify({ role }) },
  );
}

export async function removeTenantMember(tenantId: string, uid: string): Promise<void> {
  await apiRequest(
    `/api/v1/tenants/${encodeURIComponent(tenantId)}/members/${encodeURIComponent(uid)}`,
    { method: 'DELETE' },
  );
}
