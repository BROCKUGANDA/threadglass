import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import assert from 'node:assert/strict';
import {
  initializeTestEnvironment,
  assertFails,
  assertSucceeds,
} from '@firebase/rules-unit-testing';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  setDoc,
  updateDoc,
  serverTimestamp,
  query,
  where,
} from 'firebase/firestore';

let testEnv;

const TENANT = 't1';
const OTHER_TENANT = 't2';

before(async () => {
  testEnv = await initializeTestEnvironment({
    projectId: 'demo-threadglass',
    firestore: {
      host: '127.0.0.1',
      port: 8080,
      rules: readFileSync('firestore.rules', 'utf8'),
    },
  });
  await testEnv.clearFirestore();
  await testEnv.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await setDoc(doc(db, 'tenants', TENANT), {
      id: TENANT,
      name: 'Test Tenant',
      slug: 'test-tenant',
      ownerId: 'owner-1',
      plan: 'foundation',
      isDemo: true,
      retentionDays: 365,
      aiEnabled: true,
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await setDoc(doc(db, 'tenants', TENANT, 'members', 'owner-1'), {
      uid: 'owner-1',
      tenantId: TENANT,
      role: 'owner',
      displayName: 'Owner',
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await setDoc(doc(db, 'tenants', TENANT, 'members', 'ciso-1'), {
      uid: 'ciso-1',
      tenantId: TENANT,
      role: 'ciso',
      displayName: 'CISO',
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await setDoc(doc(db, 'tenants', TENANT, 'members', 'engineer-1'), {
      uid: 'engineer-1',
      tenantId: TENANT,
      role: 'engineer',
      displayName: 'Engineer',
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await setDoc(doc(db, 'tenants', TENANT, 'members', 'integration-1'), {
      uid: 'integration-1',
      tenantId: TENANT,
      role: 'integration_admin',
      displayName: 'Integration Admin',
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await setDoc(doc(db, 'tenants', TENANT, 'pathspecRules', 'rule-1'), {
      id: 'rule-1',
      tenantId: TENANT,
      name: 'Seed rule',
      yaml: 'id: rule-1\nname: Seed rule\nsubject:\n  identity: a\ntarget:\n  resource: b\ncondition:\n  type: unreachable\n  maximum_hops: 4\n  environment: production\nverification:\n  require_evidence: true\n  include_indirect_access: true',
      subjectId: 'a',
      targetId: 'b',
      maxHops: 4,
      environment: 'production',
      severity: 'high',
      enabled: true,
      version: 1,
      lastOutcome: 'FAIL',
      createdBy: 'engineer-1',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
    await setDoc(doc(db, 'tenants', OTHER_TENANT, 'members', 'other-1'), {
      uid: 'other-1',
      tenantId: OTHER_TENANT,
      role: 'owner',
      displayName: 'Other Owner',
      status: 'active',
      createdAt: new Date(),
      updatedAt: new Date(),
    });
  });
});

after(async () => {
  await testEnv?.cleanup();
});

function authed(uid, extra = {}) {
  return testEnv.authenticatedContext(uid, { email_verified: true, ...extra }).firestore();
}

function expectDenied(promise, label) {
  return assertFails(promise).catch((error) => {
    throw new Error(`${label}: expected permission denial but succeeded (${error?.message ?? error})`);
  });
}

test('unauthenticated and cross-tenant reads are denied', async () => {
  const anon = testEnv.unauthenticatedContext().firestore();
  await assertFails(getDoc(doc(anon, 'tenants', TENANT, 'pathspecRules', 'rule-1')));
  const other = authed('other-1');
  await assertFails(getDoc(doc(other, 'tenants', TENANT, 'pathspecRules', 'rule-1')));
});

test('member list queries require a tenantId filter', async () => {
  const engineer = authed('engineer-1');
  const allowed = query(
    collection(engineer, 'tenants', TENANT, 'evidence'),
    where('tenantId', '==', TENANT),
  );
  await assertSucceeds(getDocs(allowed));
  const unfiltered = query(collection(engineer, 'tenants', TENANT, 'evidence'));
  await assertFails(getDocs(unfiltered));
});

test('tenant creation is server-only', async () => {
  const owner = authed('owner-1');
  await expectDenied(
    setDoc(doc(owner, 'tenants', 'client-created'), {
      id: 'client-created',
      name: 'Client Created',
      slug: 'client-created',
      ownerId: 'owner-1',
      plan: 'enterprise',
      isDemo: true,
      retentionDays: 365,
      aiEnabled: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    'client tenant create',
  );
});

test('CISO cannot create an owner or revoke the existing owner', async () => {
  const ciso = authed('ciso-1');
  await expectDenied(
    setDoc(doc(ciso, 'tenants', TENANT, 'members', 'new-owner'), {
      uid: 'new-owner',
      tenantId: TENANT,
      role: 'owner',
      displayName: 'Escalated',
      status: 'active',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    'CISO create owner',
  );
  await expectDenied(
    setDoc(
      doc(ciso, 'tenants', TENANT, 'members', 'engineer-sub'),
      {
        uid: 'engineer-sub',
        tenantId: TENANT,
        role: 'engineer',
        displayName: 'Engineer Sub',
        status: 'active',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
    ),
    'CISO create engineer (member provisioning is server-only)',
  );
  await expectDenied(
    updateDoc(doc(ciso, 'tenants', TENANT, 'members', 'owner-1'), {
      status: 'revoked',
      updatedAt: serverTimestamp(),
    }),
    'CISO revoke owner',
  );
});

test('PathSpec rules are server-written while member reads still work', async () => {
  const integration = authed('integration-1');
  await assertSucceeds(getDoc(doc(integration, 'tenants', TENANT, 'pathspecRules', 'rule-1')));
  await expectDenied(
    setDoc(doc(integration, 'tenants', TENANT, 'pathspecRules', 'rule-2'), {
      id: 'rule-2',
      tenantId: TENANT,
      name: 'Blocked rule',
      yaml: 'id: rule-2\nname: Blocked rule\nsubject:\n  identity: a\ntarget:\n  resource: b\ncondition:\n  type: unreachable\n  maximum_hops: 4\n  environment: production\nverification:\n  require_evidence: true\n  include_indirect_access: true',
      subjectId: 'a',
      targetId: 'b',
      maxHops: 4,
      environment: 'production',
      severity: 'high',
      enabled: true,
      version: 1,
      lastOutcome: 'PENDING',
      createdBy: 'integration-1',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    'integration_admin pathspec create',
  );
  const owner = authed('owner-1');
  await expectDenied(
    setDoc(doc(owner, 'tenants', TENANT, 'pathspecRules', 'rule-3'), {
      id: 'rule-3',
      tenantId: TENANT,
      name: 'Client rule',
      yaml: 'id: rule-3\nname: Client rule\nsubject:\n  identity: a\ntarget:\n  resource: b\ncondition:\n  type: unreachable\n  maximum_hops: 4\n  environment: production\nverification:\n  require_evidence: true\n  include_indirect_access: true',
      subjectId: 'a',
      targetId: 'b',
      maxHops: 4,
      environment: 'production',
      severity: 'high',
      enabled: true,
      version: 1,
      lastOutcome: 'PENDING',
      createdBy: 'owner-1',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    'owner pathspec create (server-mediated API required)',
  );
});

test('Foundation tenants cannot write simulations or exceed plan retention', async () => {
  const owner = authed('owner-1');
  await expectDenied(
    setDoc(doc(owner, 'tenants', TENANT, 'simulations', 'sim-1'), {
      id: 'sim-1',
      tenantId: TENANT,
      name: 'Blocked simulation',
      compromisedId: 'nexus-reporting-agent',
      scenarioType: 'ai_agent_compromised',
      reachableCount: 2,
      criticalCount: 1,
      maxHops: 5,
      mitigatedEdgeIds: [],
      createdBy: 'owner-1',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    }),
    'foundation simulation create',
  );
  await expectDenied(
    updateDoc(doc(owner, 'tenants', TENANT), {
      retentionDays: 730,
      updatedAt: serverTimestamp(),
    }),
    'foundation retention above 365 days',
  );
  await assertSucceeds(
    updateDoc(doc(owner, 'tenants', TENANT), {
      retentionDays: 180,
      updatedAt: serverTimestamp(),
    }),
  );
});

test('audit logs and evidence are server-written only; members can read with tenant filter', async () => {
  const owner = authed('owner-1');
  await expectDenied(
    setDoc(doc(owner, 'tenants', TENANT, 'auditLogs', 'log-1'), {
      id: 'log-1',
      tenantId: TENANT,
      actorUid: 'owner-1',
      action: 'owner:remediation.approved',
      targetType: 'remediation_plan',
      targetId: 'rem-1',
      hash: 'tg-'.padEnd(67, 'a'),
      prevHash: 'GENESIS',
      createdAt: serverTimestamp(),
    }),
    'client audit create',
  );
  await expectDenied(
    setDoc(doc(owner, 'tenants', TENANT, 'evidence', 'ev-1'), {
      id: 'ev-1',
      tenantId: TENANT,
      category: 'remediation',
      sourceSystem: 'THREADGLASS',
      summary: 'Forged evidence',
      confidence: 'simulated',
      hash: 'tg-'.padEnd(67, 'a'),
      prevHash: 'GENESIS',
      relatedEntityId: 'edge-1',
      createdBy: 'owner-1',
      createdAt: serverTimestamp(),
    }),
    'client evidence create',
  );
  const readable = query(
    collection(owner, 'tenants', TENANT, 'auditLogs'),
    where('tenantId', '==', TENANT),
  );
  await assertSucceeds(getDocs(readable));
});

test('memberships are owner-readable and client writes are denied', async () => {
  const owner = authed('owner-1');
  await assertSucceeds(getDoc(doc(owner, 'users', 'owner-1', 'memberships', TENANT)));
  const otherUser = authed('engineer-1');
  await expectDenied(
    getDoc(doc(otherUser, 'users', 'owner-1', 'memberships', TENANT)),
    'cross-user membership read',
  );
  await expectDenied(
    setDoc(doc(owner, 'users', 'owner-1', 'memberships', TENANT), {
      tenantId: TENANT,
      role: 'owner',
      status: 'active',
    }),
    'client membership write',
  );
});

test('private profile PII is owner-only', async () => {
  const owner = authed('owner-1');
  await assertSucceeds(
    setDoc(doc(owner, 'users', 'owner-1', 'private', 'profile'), {
      uid: 'owner-1',
      email: 'owner@example.com',
      updatedAt: serverTimestamp(),
    }),
  );
  const other = authed('engineer-1');
  await assertFails(getDoc(doc(other, 'users', 'owner-1', 'private', 'profile')));
});

test('server-managed chain heads, invites and rate limits have no client access', async () => {
  const owner = authed('owner-1');
  await assertFails(getDoc(doc(owner, 'tenants', TENANT, 'chainHeads', 'auditLogs')));
  await assertFails(getDoc(doc(owner, 'invites', 'a'.repeat(64))));
  await assertFails(getDoc(doc(owner, 'rateLimits', 'api:test')));
  await assertFails(deleteDoc(doc(owner, 'tenants', TENANT, 'auditLogs', 'log-1')));
});
