import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STORAGE_KEYS,
  readStoredJson,
  resetPersistedWorkspace,
  tenantKey,
  validateAlertRules,
  validateAlertStatusMap,
  validateAuditEvents,
  validateEvidenceRecords,
  validatePreferences,
  validateSnapshots,
  validateStringArray,
  validateTenantSlice,
  validateTenants,
  writeStoredJson,
  type StorageLike,
} from './persistence';
import { buildSeedEvidenceAndAudit, NORTHSTAR_WORKSPACE, SEED_EDGES, SEED_NODES } from './seed';

class MemoryStorage implements StorageLike {
  private map = new Map<string, string>();
  failWrites = false;
  get length(): number {
    return this.map.size;
  }
  key(index: number): string | null {
    return Array.from(this.map.keys())[index] ?? null;
  }
  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string): void {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.map.set(key, value);
  }
  removeItem(key: string): void {
    this.map.delete(key);
  }
}

test('storage round-trip writes a versioned envelope and validates reads', () => {
  const storage = new MemoryStorage();
  const wrote = writeStoredJson(storage, STORAGE_KEYS.mitigations, ['edge-a'], () => '2026-01-01T00:00:00.000Z');
  assert.equal(wrote, true);
  const envelope = JSON.parse(storage.getItem(STORAGE_KEYS.mitigations)!);
  assert.equal(envelope.version, 1);
  assert.equal(envelope.savedAt, '2026-01-01T00:00:00.000Z');

  const read = readStoredJson(storage, STORAGE_KEYS.mitigations, validateStringArray(10), []);
  assert.deepEqual(read, ['edge-a']);

  // Legacy bare payloads are accepted too.
  storage.setItem('legacy', JSON.stringify(['x', 'y']));
  assert.deepEqual(readStoredJson(storage, 'legacy', validateStringArray(10), []), ['x', 'y']);
});

test('invalid, corrupt, oversized, or unwritable storage falls back safely', () => {
  const storage = new MemoryStorage();
  storage.setItem('corrupt', '{not json');
  assert.deepEqual(readStoredJson(storage, 'corrupt', validateStringArray(), ['fallback']), ['fallback']);

  storage.setItem('bad-shape', JSON.stringify({ version: 1, data: [1, 2, 3] }));
  assert.deepEqual(readStoredJson(storage, 'bad-shape', validateStringArray(), ['fallback']), ['fallback']);

  const tooMany = Array.from({ length: 11 }, (_, i) => `id-${i}`);
  assert.equal(validateStringArray(10)(tooMany), null);

  storage.failWrites = true;
  assert.equal(writeStoredJson(storage, 'x', { a: 1 }), false);
  assert.deepEqual(readStoredJson(null, 'x', validateStringArray(), ['none']), ['none']);
});

test('preferences, alert rules, statuses, snapshots, and chains validate defensively', () => {
  assert.deepEqual(validatePreferences(null), null);
  assert.deepEqual(validatePreferences({ themeAccent: 'bogus', density: 'weird' }), {
    themeAccent: 'copper',
    density: 'comfortable',
    operatorId: null,
    activeTenantId: null,
  });
  assert.equal(validatePreferences({ themeAccent: 'cyan', density: 'compact', operatorId: 'op-1', activeTenantId: 't-1' })?.themeAccent, 'cyan');
  assert.equal(validatePreferences({ activeTenantId: 't-1' })?.activeTenantId, 't-1');

  const statuses = validateAlertStatusMap({ a: 'open', b: 'bogus', c: 'resolved' });
  assert.deepEqual(statuses, { a: 'open', c: 'resolved' });

  const rules = validateAlertRules([
    {
      id: 'r1',
      name: 'Critical Finding Alert',
      metric: 'critical_findings',
      threshold: 1,
      severity: 'high',
      channel: 'slack',
      enabled: true,
    },
  ]);
  assert.equal(rules?.length, 1);
  assert.equal(validateAlertRules([{ id: 'bad', metric: 'not_a_metric' }]), null);

  const snaps = validateSnapshots([
    { id: 's1', label: 'Baseline', capturedAt: '2026-01-01', openFindingsCount: 2, totalPathSpecs: 5 },
  ]);
  assert.equal(snaps?.[0].label, 'Baseline');
  assert.deepEqual(snaps?.[0].mitigatedEdgeIds, []);

  const { evidence, audit } = buildSeedEvidenceAndAudit();
  const validatedEvidence = validateEvidenceRecords(evidence);
  const validatedAudit = validateAuditEvents(audit);
  assert.equal(validatedEvidence?.length, 5);
  assert.equal(validatedAudit?.length, 3);
  assert.equal(validatedEvidence?.[0].chainPayload, evidence[0].chainPayload);
  assert.equal(validateEvidenceRecords([{ id: 'x' }]), null);
  assert.equal(validateAuditEvents(null), null);
});

test('tenant-scoped slice validation restores valid fields and drops corrupt ones', () => {
  const slice = validateTenantSlice({
    nodes: SEED_NODES,
    edges: SEED_EDGES,
    mitigatedEdgeIds: ['edge-flagship-3-bridge'],
    alertRules: [
      { id: 'r1', name: 'Rule', metric: 'critical_findings', threshold: 1, severity: 'high', channel: 'slack', enabled: true },
    ],
    alertStatusMap: { r1: 'resolved' },
    watchlistedNodeIds: ['nexus-reporting-agent'],
    evidence: [],
    auditLogs: 'not-an-array',
  });
  assert.ok(slice);
  assert.equal(slice?.nodes?.length, SEED_NODES.length);
  assert.equal(slice?.edges?.length, SEED_EDGES.length);
  assert.deepEqual(slice?.mitigatedEdgeIds, ['edge-flagship-3-bridge']);
  assert.equal(slice?.alertRules?.length, 1);
  assert.deepEqual(slice?.alertStatusMap, { r1: 'resolved' });
  assert.equal(slice?.auditLogs, undefined);
  assert.equal(validateTenantSlice(null), null);
  assert.equal(validateTenantSlice([]), null);
  assert.equal(validateTenantSlice({ nodes: [{ id: 'bad' }] })?.nodes, undefined);

  const tenants = validateTenants([
    { ...NORTHSTAR_WORKSPACE, id: 't-1', name: 'Tenant One', plan: 'professional', retentionDays: 180, aiEnabled: false },
  ]);
  assert.equal(tenants?.length, 1);
  assert.equal(tenants?.[0].plan, 'professional');
  assert.equal(tenants?.[0].aiEnabled, false);
  assert.equal(validateTenants([{ id: 'x', name: '' }]), null);
  assert.equal(tenantKey('base', 'tenant-1'), 'base::tenant-1');
});

test('resetPersistedWorkspace removes all known keys and tenant-prefixed keys', () => {
  const storage = new MemoryStorage();
  for (const key of Object.values(STORAGE_KEYS)) storage.setItem(key, 'x');
  storage.setItem(tenantKey(STORAGE_KEYS.tenantSlice, 'tenant-a'), 'x');
  storage.setItem('unrelated_key', 'keep');
  const removed = resetPersistedWorkspace(storage);
  assert.ok(removed.length >= Object.keys(STORAGE_KEYS).length + 1);
  for (const key of Object.values(STORAGE_KEYS)) assert.equal(storage.getItem(key), null);
  assert.equal(storage.getItem(tenantKey(STORAGE_KEYS.tenantSlice, 'tenant-a')), null);
  assert.equal(storage.getItem('unrelated_key'), 'keep');
  assert.deepEqual(resetPersistedWorkspace(null), []);
});
