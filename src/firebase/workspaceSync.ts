import { User } from 'firebase/auth';
import {
  collection,
  db,
  doc,
  getDoc,
  getDocs,
  handleFirestoreError,
  limit,
  OperationType,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from './client';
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
import { computeTamperEvidentHash } from '../engine/security';

export interface CloudWorkspaceSnapshot {
  tenants: TenantWorkspace[];
  rules: PathSpecRule[];
  simulations: SimulationScenario[];
  remediations: RemediationPlan[];
  evidence: EvidenceRecord[];
  auditLogs: AuditEvent[];
}

export async function bootstrapUserAndDefaultTenant(
  user: User,
  orgName = 'NORTHSTAR INDUSTRIES',
): Promise<TenantWorkspace | null> {
  if (!db) return null;
  const uid = user.uid;
  const tenantId = `org-${uid.slice(0, 10)}-northstar`.replace(/[^a-zA-Z0-9_-]/g, '');
  const slug = tenantId.toLowerCase();

  try {
    // Updates must preserve immutable createdAt; only include it on create.
    const userRef = doc(db, 'users', uid);
    const existingUser = await getDoc(userRef);
    const batch = writeBatch(db);
    if (existingUser.exists()) {
      batch.set(
        userRef,
        {
          displayName: (user.displayName || 'Security Operator').slice(0, 100),
          activeTenantId: tenantId,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    } else {
      batch.set(userRef, {
        uid,
        displayName: (user.displayName || 'Security Operator').slice(0, 100),
        activeTenantId: tenantId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }

    if (user.email) {
      const privRef = doc(db, 'users', uid, 'private', 'profile');
      batch.set(
        privRef,
        {
          uid,
          email: user.email.slice(0, 200),
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
    }

    const tenantRef = doc(db, 'tenants', tenantId);
    batch.set(tenantRef, {
      id: tenantId,
      name: orgName.slice(0, 120),
      slug,
      ownerId: uid,
      plan: 'enterprise',
      isDemo: true,
      retentionDays: 365,
      aiEnabled: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    const memberRef = doc(db, 'tenants', tenantId, 'members', uid);
    batch.set(memberRef, {
      uid,
      tenantId,
      role: 'owner',
      displayName: (user.displayName || 'Workspace Owner').slice(0, 100),
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch.commit();

    return {
      id: tenantId,
      name: orgName,
      slug,
      plan: 'enterprise',
      isDemo: true,
      retentionDays: 365,
      aiEnabled: true,
      lastSyncAt: new Date().toISOString(),
      snapshotId: `snap-${Date.now().toString(36)}`,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}`);
  }
}

export async function createCustomTenant(
  user: User,
  orgName: string,
  plan: TenantWorkspace['plan'],
): Promise<TenantWorkspace | null> {
  if (!db) return null;
  const uid = user.uid;
  const rawSlug = orgName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 28);
  const cleanSlug = rawSlug.length >= 2 ? rawSlug : `org-${rawSlug || 'workspace'}`;
  const tenantId = `t-${cleanSlug}-${Date.now().toString(36)}`;

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'tenants', tenantId), {
      id: tenantId,
      name: orgName.slice(0, 120),
      slug: cleanSlug,
      ownerId: uid,
      plan,
      isDemo: true,
      retentionDays: 365,
      aiEnabled: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'tenants', tenantId, 'members', uid), {
      uid,
      tenantId,
      role: 'owner',
      displayName: (user.displayName || 'Workspace Owner').slice(0, 100),
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
    return {
      id: tenantId,
      name: orgName,
      slug: cleanSlug,
      plan,
      isDemo: true,
      retentionDays: 365,
      aiEnabled: true,
      lastSyncAt: new Date().toISOString(),
      snapshotId: `snap-${Date.now().toString(36)}`,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `tenants/${tenantId}`);
  }
}

export async function loadUserTenants(uid: string): Promise<TenantWorkspace[]> {
  if (!db) return [];
  try {
    const q = query(
      collection(db, 'tenants'),
      where('ownerId', '==', uid),
      limit(10),
    );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data();
      return {
        id: data.id,
        name: data.name,
        slug: data.slug,
        plan: data.plan || 'enterprise',
        isDemo: Boolean(data.isDemo),
        retentionDays: Number(data.retentionDays || 365),
        aiEnabled: Boolean(data.aiEnabled ?? true),
        lastSyncAt: new Date().toISOString(),
        snapshotId: 'snap-cloud',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'tenants');
  }
}

export async function savePathSpecRuleToCloud(
  tenantId: string,
  uid: string,
  rule: PathSpecRule,
  lastOutcome: 'PASS' | 'FAIL' | 'INCONCLUSIVE' | 'ERROR' | 'PENDING',
): Promise<void> {
  if (!db) return;
  const path = `tenants/${tenantId}/pathspecRules/${rule.id}`;
  try {
    const ref = doc(db, 'tenants', tenantId, 'pathspecRules', rule.id);
    const fields = {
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
      updatedAt: serverTimestamp(),
    };
    const existing = await getDoc(ref);
    if (existing.exists()) {
      // Preserve immutable createdAt/createdBy/tenantId required by security rules.
      await updateDoc(ref, fields);
    } else {
      await setDoc(ref, {
        id: rule.id,
        tenantId,
        ...fields,
        createdBy: uid,
        createdAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveSimulationToCloud(
  tenantId: string,
  uid: string,
  sim: SimulationScenario,
  reachableCount: number,
  criticalCount: number,
): Promise<void> {
  if (!db) return;
  const path = `tenants/${tenantId}/simulations/${sim.id}`;
  try {
    await setDoc(doc(db, 'tenants', tenantId, 'simulations', sim.id), {
      id: sim.id,
      tenantId,
      name: sim.name.slice(0, 140),
      compromisedId: sim.compromisedId.slice(0, 128),
      scenarioType: sim.scenarioType.slice(0, 80),
      reachableCount,
      criticalCount,
      maxHops: sim.maxHops,
      mitigatedEdgeIds: sim.mitigatedEdgeIds.slice(0, 50),
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function saveRemediationToCloud(
  tenantId: string,
  uid: string,
  rem: RemediationPlan,
): Promise<void> {
  if (!db) return;
  const path = `tenants/${tenantId}/remediations/${rem.id}`;
  try {
    await setDoc(doc(db, 'tenants', tenantId, 'remediations', rem.id), {
      id: rem.id,
      tenantId,
      findingId: rem.findingId.slice(0, 128),
      title: rem.title.slice(0, 160),
      targetEdgeId: rem.targetEdgeId.slice(0, 128),
      proposedAction: rem.proposedAction,
      status: rem.status === 'proposed' || rem.status === 'simulated' ? rem.status : 'proposed',
      proposedBy: uid,
      idempotencyKey: rem.idempotencyKey.slice(0, 128),
      rollbackPlan: rem.rollbackInstructions.slice(0, 1000),
      beforePathCount: rem.beforePathCount,
      afterPathCount: rem.afterPathCount,
      preservationPassed: rem.preservationChecks.every((c) => c.passed),
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

function timestampMillis(value: unknown): number {
  if (value && typeof value === 'object' && typeof (value as { toMillis?: () => number }).toMillis === 'function') {
    try {
      return (value as { toMillis: () => number }).toMillis();
    } catch {
      return 0;
    }
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isFinite(parsed) ? parsed : 0;
  }
  if (typeof value === 'number' && Number.isFinite(value)) return value;
  return 0;
}

function latestChainHash(docs: Array<Record<string, unknown>>): string {
  if (docs.length === 0) return 'GENESIS';
  const latest = docs
    .slice()
    .sort((a, b) => timestampMillis(b.createdAt) - timestampMillis(a.createdAt))[0];
  const hash = latest?.hash;
  return typeof hash === 'string' && hash.length > 0 ? hash : 'GENESIS';
}

async function getLatestChainHash(
  tenantId: string,
  subcollection: 'auditLogs' | 'evidence',
): Promise<string> {
  if (!db) return 'GENESIS';
  try {
    // Rules require every list query to filter on tenantId.
    const snap = await getDocs(
      query(
        collection(db, 'tenants', tenantId, subcollection),
        where('tenantId', '==', tenantId),
      ),
    );
    return latestChainHash(snap.docs.map((d) => d.data() as Record<string, unknown>));
  } catch (error) {
    console.warn('[tg-cloud-chain-read]', subcollection, error instanceof Error ? error.message : String(error));
    return 'GENESIS';
  }
}

export async function appendAuditAndEvidenceToCloud(
  tenantId: string,
  uid: string,
  role: TenantRole,
  action: string,
  targetType: string,
  targetId: string,
  summary: string,
  category: EvidenceRecord['category'] = 'remediation',
): Promise<void> {
  const firestore = db;
  if (!firestore) return;
  const suffix = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
  const logId = `log-${suffix}`;
  const evId = `ev-${suffix}`;
  try {
    const [auditPrevHash, evidencePrevHash] = await Promise.all([
      getLatestChainHash(tenantId, 'auditLogs'),
      getLatestChainHash(tenantId, 'evidence'),
    ]);
    const auditAction = `${role}:${action}`.slice(0, 120);
    const auditHash = computeTamperEvidentHash(
      `audit|${tenantId}|${uid}|${auditAction}|${targetType}|${targetId}|${summary}`,
      auditPrevHash,
    );
    const evidenceHash = computeTamperEvidentHash(
      `evidence|${tenantId}|${uid}|${targetType}|${targetId}|${summary}`,
      evidencePrevHash,
    );
    const batch = writeBatch(firestore);
    batch.set(doc(firestore, 'tenants', tenantId, 'auditLogs', logId), {
      id: logId,
      tenantId,
      actorUid: uid,
      action: auditAction,
      targetType: targetType.slice(0, 80),
      targetId: targetId.slice(0, 128),
      hash: auditHash,
      prevHash: auditPrevHash,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(firestore, 'tenants', tenantId, 'evidence', evId), {
      id: evId,
      tenantId,
      category,
      sourceSystem: 'THREADGLASS Workspace',
      summary: summary.slice(0, 1000),
      confidence: 'simulated',
      hash: evidenceHash,
      prevHash: evidencePrevHash,
      relatedEntityId: targetId.slice(0, 128),
      createdBy: uid,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/auditLogs/${logId}`);
  }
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
  if (!db) return;
  const path = `tenants/${tenantId}/remediations/${remId}`;
  const fields: Record<string, unknown> = {
    status: transition.status,
    updatedAt: serverTimestamp(),
  };
  if (transition.approvedByUid !== undefined) fields.approvedBy = transition.approvedByUid.slice(0, 128);
  if (transition.beforePathCount !== undefined) fields.beforePathCount = Math.max(0, Math.min(10000, Math.round(transition.beforePathCount)));
  if (transition.afterPathCount !== undefined) fields.afterPathCount = Math.max(0, Math.min(10000, Math.round(transition.afterPathCount)));
  if (transition.preservationPassed !== undefined) fields.preservationPassed = Boolean(transition.preservationPassed);
  try {
    await updateDoc(doc(db, 'tenants', tenantId, 'remediations', remId), fields);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function updateTenantSettingsInCloud(
  tenantId: string,
  updates: { name?: string; plan?: TenantWorkspace['plan']; retentionDays?: number; aiEnabled?: boolean },
): Promise<void> {
  if (!db) return;
  const path = `tenants/${tenantId}`;
  try {
    await updateDoc(doc(db, 'tenants', tenantId), {
      ...updates,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export interface CloudTenantHydration {
  rules: PathSpecRule[];
  simulations: SimulationScenario[];
  remediations: RemediationPlan[];
  evidence: EvidenceRecord[];
  auditLogs: AuditEvent[];
}

function cloudTimestampToIso(value: unknown): string {
  if (value && typeof value === 'object' && typeof (value as { toDate?: () => Date }).toDate === 'function') {
    try {
      return (value as { toDate: () => Date }).toDate().toISOString();
    } catch {
      return new Date().toISOString();
    }
  }
  if (typeof value === 'string' && value) return value;
  return new Date().toISOString();
}

async function readCloudCollection(
  tenantId: string,
  subcollection: 'pathspecRules' | 'simulations' | 'remediations' | 'evidence' | 'auditLogs',
): Promise<Array<Record<string, unknown>>> {
  if (!db) return [];
  try {
    // Rules require a tenantId equality filter on every list query. Sorting is
    // done client-side so no composite index is needed.
    const snap = await getDocs(
      query(
        collection(db, 'tenants', tenantId, subcollection),
        where('tenantId', '==', tenantId),
      ),
    );
    return snap.docs
      .map((d) => d.data() as Record<string, unknown>)
      .sort((a, b) => timestampMillis(b.createdAt) - timestampMillis(a.createdAt))
      .slice(0, 300);
  } catch (error) {
    console.warn('[tg-cloud-hydration]', subcollection, error instanceof Error ? error.message : String(error));
    return [];
  }
}

/**
 * Reads previously saved cloud workspace records for a tenant so signed-in
 * users can hydrate rules, simulations, remediation drafts, and vault history
 * after sign-in or tenant switch instead of cloud writes being write-only.
 */
export async function loadTenantCloudWorkspace(
  tenantId: string,
): Promise<CloudTenantHydration> {
  if (!db) {
    return { rules: [], simulations: [], remediations: [], evidence: [], auditLogs: [] };
  }
  const [rawRules, rawSims, rawRems, rawEvidence, rawAudit] = await Promise.all([
    readCloudCollection(tenantId, 'pathspecRules'),
    readCloudCollection(tenantId, 'simulations'),
    readCloudCollection(tenantId, 'remediations'),
    readCloudCollection(tenantId, 'evidence'),
    readCloudCollection(tenantId, 'auditLogs'),
  ]);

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
        businessJustification: 'Hydrated from Firestore remediation record.',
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
      return {
        id: String(e.id).slice(0, 128),
        category: (['observation', 'pathspec_run', 'simulation', 'remediation', 'report'].includes(
          String(e.category),
        )
          ? e.category
          : 'observation') as EvidenceRecord['category'],
        sourceSystem: String(e.sourceSystem ?? 'Cloud Workspace').slice(0, 120),
        sourceObjectId: String(e.relatedEntityId ?? e.id).slice(0, 200),
        snapshotId: 'cloud',
        collectedAt: created,
        observedAt: created,
        normalizationVersion: 'cloud.v1',
        hash: String(e.hash).slice(0, 128),
        prevHash: String(e.prevHash ?? 'GENESIS').slice(0, 128),
        redactionStatus: 'clean',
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
      const action = colonIdx > 0 ? rawAction.slice(colonIdx + 1) : rawAction;
      const validRoles = new Set([
        'owner',
        'ciso',
        'analyst',
        'engineer',
        'integration_admin',
        'auditor',
        'observer',
      ]);
      return {
        id: String(a.id).slice(0, 128),
        actor: String(a.actorUid ?? 'Cloud Operator').slice(0, 160),
        role: (validRoles.has(rolePrefix) ? rolePrefix : 'integration_admin') as AuditEvent['role'],
        action: action.slice(0, 160),
        targetType: String(a.targetType ?? 'record').slice(0, 80),
        targetId: String(a.targetId ?? '').slice(0, 160),
        timestamp: cloudTimestampToIso(a.createdAt),
        hash: String(a.hash).slice(0, 128),
        prevHash: String(a.prevHash ?? 'GENESIS').slice(0, 128),
        details: `Cloud audit event (${action}).`,
      };
    });

  return { rules, simulations, remediations, evidence, auditLogs };
}
