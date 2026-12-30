import test from 'node:test';
import assert from 'node:assert/strict';

/**
 * PostgreSQL backend integration test.
 *
 * Runs only when THREADGLASS_TEST_PG_URL points at a disposable PostgreSQL
 * database (e.g. a Render Postgres test database). Exercises the document
 * store, transactions, batches and the auth tables against real PostgreSQL.
 */
const pgUrl = process.env.THREADGLASS_TEST_PG_URL?.trim();
const maybeTest = pgUrl ? test : test.skip;

if (pgUrl) {
  process.env.THREADGLASS_DATABASE_URL = pgUrl;
  delete process.env.THREADGLASS_DB_PATH;
}

maybeTest('PostgreSQL backend: documents, queries, batch, transactions and increments', async () => {
  const { getDb, resetDbForTests, FieldValue } = await import('../server/store');
  resetDbForTests();
  const db = getDb();
  assert.equal(db.kind, 'postgres');
  const suffix = Date.now().toString(36);

  const col = db.collection(`pgtest_items_${suffix}`);
  await col.doc('a').set({ name: 'Alpha', rank: 2, status: 'active', createdAt: FieldValue.serverTimestamp() });
  await col.doc('b').set({ name: 'Beta', rank: 1, status: 'active' });
  await col.doc('c').set({ name: 'Gamma', rank: 3, status: 'archived' });

  const snap = await col.doc('a').get();
  assert.equal(snap.exists, true);
  assert.equal(snap.data()?.name, 'Alpha');
  assert.equal(typeof snap.data()?.createdAt, 'string');

  await col.doc('a').set({ rank: 5 }, { merge: true });
  assert.equal((await col.doc('a').get()).data()?.name, 'Alpha');
  assert.equal((await col.doc('a').get()).data()?.rank, 5);

  const active = await col.where('status', '==', 'active').orderBy('rank', 'desc').limit(1).get();
  assert.equal(active.size, 1);
  assert.equal(active.docs[0].id, 'a');

  await col.doc('a').update({ status: 'paused' });
  assert.equal((await col.doc('a').get()).data()?.status, 'paused');

  const batch = db.batch();
  batch.set(col.doc('d'), { name: 'Delta', rank: 4, status: 'active' });
  batch.set(col.doc('e'), { name: 'Epsilon', rank: 6, status: 'active' });
  await batch.commit();
  assert.equal((await col.where('status', '==', 'active').get()).size, 3);

  await assert.rejects(
    db.runTransaction(async (tx) => {
      const ref = col.doc('b');
      const current = await tx.get(ref);
      await tx.set(ref, { rank: Number(current.data()?.rank) + 10 });
      throw new Error('rollback-me');
    }),
    /rollback-me/,
  );
  assert.equal((await col.doc('b').get()).data()?.rank, 1);

  await db.runTransaction(async (tx) => {
    const ref = col.doc('b');
    const current = await tx.get(ref);
    await tx.set(ref, { rank: Number(current.data()?.rank) + 10 });
  });
  assert.equal((await col.doc('b').get()).data()?.rank, 11);

  await col.doc('c').set({ rank: FieldValue.increment(4) }, { merge: true });
  assert.equal((await col.doc('c').get()).data()?.rank, 7);

  await col.doc('c').delete();
  assert.equal((await col.doc('c').get()).exists, false);
  await db.close();
  resetDbForTests();
});

maybeTest('PostgreSQL backend: first-party auth tables, sessions and admin promotion', async () => {
  const { getDb, resetDbForTests } = await import('../server/store');
  const auth = await import('../server/auth');
  resetDbForTests();
  const db = getDb();
  assert.equal(db.kind, 'postgres');
  const email = `pg-${Date.now()}@example.com`;

  const reg = await auth.registerUser({ email, password: 'password123', displayName: 'PG User' });
  assert.equal(reg.ok, true);
  if (!reg.ok) return;
  assert.equal(await auth.authenticateUser(email, 'wrong'), null);
  const user = await auth.authenticateUser(email, 'password123');
  assert.equal(user?.uid, reg.user.uid);

  const session = await auth.createSession(user!.uid);
  assert.equal((await auth.getSessionUser(session.token))?.email, email);
  await auth.revokeSession(session.token);
  assert.equal(await auth.getSessionUser(session.token), null);

  process.env.THREADGLASS_PLATFORM_ADMINS = email;
  try {
    const promoted = await auth.getUserByUid(user!.uid);
    assert.equal(promoted?.platformAdmin, true);
  } finally {
    delete process.env.THREADGLASS_PLATFORM_ADMINS;
  }

  // Cleanup test rows.
  await db.sql.run('DELETE FROM auth_sessions WHERE uid = ?', [user!.uid]);
  await db.sql.run('DELETE FROM auth_users WHERE uid = ?', [user!.uid]);
  await db.close();
  resetDbForTests();
});
