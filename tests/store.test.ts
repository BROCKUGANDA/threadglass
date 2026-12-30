import test from 'node:test';
import assert from 'node:assert/strict';
import { createMemoryDb, FieldValue, StoreError } from '../server/store';

test('document store supports CRUD, merge and server timestamps', async () => {
  const db = createMemoryDb();
  const ref = db.collection('tenants').doc('t1');
  assert.equal((await ref.get()).exists, false);
  await ref.set({ name: 'Acme', plan: 'foundation', createdAt: FieldValue.serverTimestamp() });
  const snap = await ref.get();
  assert.equal(snap.exists, true);
  assert.equal(snap.data()?.name, 'Acme');
  assert.equal(typeof snap.data()?.createdAt, 'string');
  assert.ok(Date.parse(String(snap.data()?.createdAt)) > 0);

  await ref.set({ plan: 'professional' }, { merge: true });
  const merged = (await ref.get()).data();
  assert.equal(merged?.name, 'Acme');
  assert.equal(merged?.plan, 'professional');

  await ref.update({ aiEnabled: true });
  assert.equal((await ref.get()).data()?.aiEnabled, true);

  await assert.rejects(
    () => db.collection('tenants').doc('missing').update({ x: 1 }),
    (err: unknown) => err instanceof StoreError && err.status === 404,
  );

  await ref.delete();
  assert.equal((await ref.get()).exists, false);
});

test('collection queries filter, order and limit nested documents', async () => {
  const db = createMemoryDb();
  const col = db.collection('tenants/t1/members');
  await col.doc('a').set({ role: 'owner', status: 'active', rank: 3 });
  await col.doc('b').set({ role: 'analyst', status: 'active', rank: 2 });
  await col.doc('c').set({ role: 'observer', status: 'revoked', rank: 1 });

  const active = await col.where('status', '==', 'active').get();
  assert.equal(active.size, 2);
  const ordered = await col.where('status', '==', 'active').orderBy('rank', 'desc').limit(1).get();
  assert.equal(ordered.docs[0].id, 'a');
  const inRoles = await col.where('role', 'in', ['owner', 'observer']).get();
  assert.equal(inRoles.size, 2);
  const sub = await db.collection('tenants').doc('t1').collection('members').get();
  assert.equal(sub.size, 3);
});

test('batches commit atomically and transactions roll back on failure', async () => {
  const db = createMemoryDb();
  const batch = db.batch();
  batch.set(db.collection('a').doc('1'), { v: 1 });
  batch.set(db.collection('a').doc('2'), { v: 2 });
  await batch.commit();
  assert.equal((await db.collection('a').get()).size, 2);

  await assert.rejects(
    db.runTransaction(async (tx) => {
      const ref = db.collection('a').doc('1');
      const snap = await tx.get(ref);
      await tx.set(ref, { v: Number(snap.data()?.v) + 10 });
      throw new Error('boom');
    }),
    /boom/,
  );
  assert.equal((await db.collection('a').doc('1').get()).data()?.v, 1);

  await db.runTransaction(async (tx) => {
    const ref = db.collection('a').doc('1');
    const snap = await tx.get(ref);
    await tx.set(ref, { v: Number(snap.data()?.v) + 10 });
  });
  assert.equal((await db.collection('a').doc('1').get()).data()?.v, 11);
});

test('increment field values apply against the existing document', async () => {
  const db = createMemoryDb();
  const ref = db.collection('counters').doc('c1');
  await ref.set({ count: 2 });
  await ref.set({ count: FieldValue.increment(3) }, { merge: true });
  assert.equal((await ref.get()).data()?.count, 5);
});

test('sql executor supports auth-style statements', async () => {
  const db = createMemoryDb();
  await db.sql.exec(`
    CREATE TABLE IF NOT EXISTS sample_auth (uid TEXT PRIMARY KEY, email TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
  `);
  const inserted = await db.sql.run('INSERT INTO sample_auth (uid, email, active) VALUES (?, ?, ?)', [
    'u1',
    'a@example.com',
    1,
  ]);
  assert.equal(inserted.changes, 1);
  const row = await db.sql.get<{ uid: string; email: string; active: number }>(
    'SELECT * FROM sample_auth WHERE email = ?',
    ['a@example.com'],
  );
  assert.equal(row?.uid, 'u1');
  assert.equal(Number(row?.active), 1);
  const rows = await db.sql.all('SELECT * FROM sample_auth');
  assert.equal(rows.length, 1);
});
