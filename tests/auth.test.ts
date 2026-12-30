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

test('first registered account becomes platform admin and duplicate emails are rejected', () => {
  const first = registerUser({ email: 'Owner@Example.com', password: 'password123', displayName: 'Owner' });
  assert.equal(first.ok, true);
  if (!first.ok) return;
  assert.equal(first.user.email, 'owner@example.com');
  assert.equal(first.user.platformAdmin, true);
  assert.equal(first.user.privilege, 'admin');

  const duplicate = registerUser({ email: 'owner@example.com', password: 'password123' });
  assert.equal(duplicate.ok, false);
  if (!duplicate.ok) assert.equal(duplicate.code, 'email_in_use');

  const second = registerUser({ email: 'analyst@example.com', password: 'password456' });
  assert.equal(second.ok, true);
  if (second.ok) {
    assert.equal(second.user.platformAdmin, false);
    assert.equal(second.user.privilege, 'standard');
  }
});

test('registration validates email and password strength', () => {
  const badEmail = registerUser({ email: 'not-an-email', password: 'password123' });
  assert.equal(badEmail.ok, false);
  if (!badEmail.ok) assert.equal(badEmail.code, 'invalid_email');

  const weak = registerUser({ email: 'weak@example.com', password: 'short' });
  assert.equal(weak.ok, false);
  if (!weak.ok) assert.equal(weak.code, 'weak_password');
});

test('sessions are opaque, revocable and expire cleanly', () => {
  const login = authenticateUser('owner@example.com', 'password123');
  assert.ok(login);
  assert.equal(authenticateUser('owner@example.com', 'wrong-password'), null);

  const session = createSession(login!.uid);
  assert.equal(getSessionUser(session.token)?.uid, login!.uid);
  assert.equal(getSessionUser('x'.repeat(64)), null);

  revokeSession(session.token);
  assert.equal(getSessionUser(session.token), null);

  const second = createSession(login!.uid);
  revokeAllSessions(login!.uid);
  assert.equal(getSessionUser(second.token), null);
});

test('password updates invalidate old credentials', () => {
  const created = registerUser({ email: 'rotate@example.com', password: 'initialpass1' });
  assert.equal(created.ok, true);
  const user = authenticateUser('rotate@example.com', 'initialpass1');
  assert.ok(user);
  assert.equal(updateUserPassword(user!.uid, 'short'), false);
  assert.equal(updateUserPassword(user!.uid, 'newpassword789'), true);
  assert.equal(authenticateUser('rotate@example.com', 'initialpass1'), null);
  assert.ok(authenticateUser('rotate@example.com', 'newpassword789'));
});

test('platform admin env list promotes existing accounts and grantPlatformAdmin works', () => {
  const created = registerUser({ email: 'promote@example.com', password: 'password123' });
  assert.equal(created.ok, true);
  if (!created.ok) return;
  assert.equal(created.user.platformAdmin, false);

  process.env.THREADGLASS_PLATFORM_ADMINS = 'promote@example.com';
  try {
    const promoted = getUserByUid(created.user.uid);
    assert.equal(promoted?.platformAdmin, true);
    assert.equal(promoted?.privilege, 'admin');
  } finally {
    delete process.env.THREADGLASS_PLATFORM_ADMINS;
  }

  const other = registerUser({ email: 'manual-admin@example.com', password: 'password123' });
  assert.equal(other.ok, true);
  if (!other.ok) return;
  assert.equal(other.user.platformAdmin, false);
  const granted = grantPlatformAdmin('manual-admin@example.com');
  assert.equal(granted.ok, true);
  if (granted.ok) assert.equal(granted.user.platformAdmin, true);
  assert.equal(grantPlatformAdmin('missing@example.com').ok, false);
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
