import { User } from 'firebase/auth';
import {
  collection,
  db,
  doc,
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
    const batch = writeBatch(db);
    const userRef = doc(db, 'users', uid);
    batch.set(
      userRef,
      {
        uid,
        displayName: (user.displayName || 'Security Operator').slice(0, 100),
        activeTenantId: tenantId,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: true },
    );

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
  const cleanSlug = orgName
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 32) || 'workspace';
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
    await setDoc(doc(db, 'tenants', tenantId, 'pathspecRules', rule.id), {
      id: rule.id,
      tenantId,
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
      createdBy: uid,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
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

export async function appendAuditAndEvidenceToCloud(
  tenantId: string,
  uid: string,
  role: TenantRole,
  action: string,
  targetType: string,
  targetId: string,
  summary: string,
  prevHash = 'GENESIS',
): Promise<void> {
  if (!db) return;
  const logId = `log-${Date.now().toString(36)}`;
  const evId = `ev-${Date.now().toString(36)}`;
  const hash = computeTamperEvidentHash(`${tenantId}|${action}|${targetId}`, prevHash);

  try {
    const batch = writeBatch(db);
    batch.set(doc(db, 'tenants', tenantId, 'auditLogs', logId), {
      id: logId,
      tenantId,
      actorUid: uid,
      action: `${role}:${action}`.slice(0, 120),
      targetType: targetType.slice(0, 80),
      targetId: targetId.slice(0, 128),
      hash,
      prevHash,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'tenants', tenantId, 'evidence', evId), {
      id: evId,
      tenantId,
      category: 'remediation',
      sourceSystem: 'THREADGLASS Workspace',
      summary: summary.slice(0, 1000),
      confidence: 'simulated',
      hash,
      prevHash,
      relatedEntityId: targetId.slice(0, 128),
      createdBy: uid,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `tenants/${tenantId}/auditLogs/${logId}`);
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
