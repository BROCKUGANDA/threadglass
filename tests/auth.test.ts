import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  authenticateUser,
  createSession,
  getSessionUser,
  getUserByUid,
  grantPlatformAdmin,
  registerUser,
  revokeAllSessions,
  revokeSession,
  updateUserPassword,
  verifyPassword,
  hashPassword,
} from '../server/auth';
import { resetDbForTests } from '../server/store';

process.env.THREADGLASS_DB_PATH = path.join(
  os.tmpdir(),
  `threadglass-auth-test-${process.pid}-${Date.now()}.sqlite`,
);
delete process.env.THREADGLASS_PLATFORM_ADMINS;
delete process.env.THREADGLASS_DATABASE_URL;
delete process.env.DATABASE_URL;
try {
  fs.rmSync(process.env.THREADGLASS_DB_PATH, { force: true });
} catch {
  // ignore
}
resetDbForTests();

test('password hashing uses salted scrypt and verifies safely', () => {
  const hash = hashPassword('correct horse battery');
  assert.match(hash, /^scrypt\$[a-f0-9]+\$[a-f0-9]+$/);
  assert.equal(verifyPassword('correct horse battery', hash), true);
  assert.equal(verifyPassword('wrong password', hash), false);
  assert.equal(verifyPassword('anything', 'not-a-hash'), false);
  assert.notEqual(hashPassword('same-password'), hashPassword('same-password'));
});

test('first registered account becomes platform admin and duplicate emails are rejected', async () => {
  const first = await registerUser({ email: 'Owner@Example.com', password: 'password123', displayName: 'Owner' });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.user.email, 'owner@example.com');
  assert.equal(first.user.platformAdmin, true);
  assert.equal(first.user.privilege, 'admin');

  const duplicate = await registerUser({ email: 'owner@example.com', password: 'password123' });
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.code, 'email_in_use');

  const second = await registerUser({ email: 'analyst@example.com', password: 'password456' });
  assert.equal(second.ok, true);
  if (second.ok) {
    assert.equal(second.user.platformAdmin, false);
    assert.equal(second.user.privilege, 'standard');
  }
});

test('registration validates email and password strength', async () => {
  const badEmail = await registerUser({ email: 'not-an-email', password: 'password123' });
  assert.equal(badEmail.ok, false);
  if (!badEmail.ok) assert.equal(badEmail.code, 'invalid_email');

  const weak = await registerUser({ email: 'weak@example.com', password: 'short' });
  assert.equal(weak.ok, false);
  if (!weak.ok) assert.equal(weak.code, 'weak_password');
});

test('sessions are opaque, revocable and expire cleanly', async () => {
  const login = await authenticateUser('owner@example.com', 'password123');
  assert.ok(login);
  assert.equal(await authenticateUser('owner@example.com', 'wrong-password'), null);

  const session = await createSession(login!.uid);
  assert.equal((await getSessionUser(session.token))?.uid, login!.uid);
  assert.equal(await getSessionUser('x'.repeat(64)), null);

  await revokeSession(session.token);
  assert.equal(await getSessionUser(session.token), null);

  const second = await createSession(login!.uid);
  await revokeAllSessions(login!.uid);
  assert.equal(await getSessionUser(second.token), null);
});

test('password updates invalidate old credentials', async () => {
  const created = await registerUser({ email: 'rotate@example.com', password: 'initialpass1' });
  assert.equal(created.ok, true);
  const user = await authenticateUser('rotate@example.com', 'initialpass1');
  assert.ok(user);
  assert.equal(await updateUserPassword(user!.uid, 'short'), false);
  assert.equal(await updateUserPassword(user!.uid, 'newpassword789'), true);
  assert.equal(await authenticateUser('rotate@example.com', 'initialpass1'), null);
  assert.ok(await authenticateUser('rotate@example.com', 'newpassword789'));
});

test('platform admin env list promotes existing accounts and grantPlatformAdmin works', async () => {
  const created = await registerUser({ email: 'promote@example.com', password: 'password123' });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.user.platformAdmin, false);

  process.env.THREADGLASS_PLATFORM_ADMINS = 'promote@example.com';
  try {
    const promoted = await getUserByUid(created.user.uid);
    assert.equal(promoted?.platformAdmin, true);
    assert.equal(promoted?.privilege, 'admin');
  } finally {
    delete process.env.THREADGLASS_PLATFORM_ADMINS;
  }

  const other = await registerUser({ email: 'manual-admin@example.com', password: 'password123' });
  assert.equal(other.ok, true);
  if (!other.ok) return;
  assert.equal(other.user.platformAdmin, false);
  const granted = await grantPlatformAdmin('manual-admin@example.com');
  assert.equal(granted.ok, true);
  if (granted.ok) assert.equal(granted.user.platformAdmin, true);
  assert.equal((await grantPlatformAdmin('missing@example.com')).ok, false);
});

test.after(() => {
  resetDbForTests();
  try {
    fs.rmSync(process.env.THREADGLASS_DB_PATH!, { force: true });
    fs.rmSync(`${process.env.THREADGLASS_DB_PATH!}-wal`, { force: true });
    fs.rmSync(`${process.env.THREADGLASS_DB_PATH!}-shm`, { force: true });
  } catch {
    // ignore cleanup errors
  }
});
