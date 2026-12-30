import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  cleanupExpiredAuthRecords,
  consumeAuthToken,
  createAuthToken,
  createSession,
  getUserByUid,
  markEmailVerified,
  registerUser,
} from '../server/auth';
import { resetDbForTests } from '../server/store';
import {
  BILLING_ADDONS,
  BILLING_ADDON_ORDER,
  getBillingAddonQuote,
} from '../src/engine/billing';

process.env.THREADGLASS_DB_PATH = path.join(
  os.tmpdir(),
  `threadglass-features-test-${process.pid}-${Date.now()}.sqlite`,
);
delete process.env.THREADGLASS_DATABASE_URL;
delete process.env.DATABASE_URL;
delete process.env.THREADGLASS_PLATFORM_ADMINS;
delete process.env.RESEND_API_KEY;
delete process.env.RESEND_FROM;
try {
  fs.rmSync(process.env.THREADGLASS_DB_PATH, { force: true });
} catch {
  // ignore
}
resetDbForTests();

test('auth tokens are single-use, purpose-bound and expiring', async () => {
  const reg = await registerUser({ email: 'tokens@example.com', password: 'password123' });
  assert.equal(reg.ok, true);
  if (!reg.ok) return;

  const { token } = await createAuthToken(reg.user.uid, reg.user.email, 'verify_email', 60_000);
  // Wrong purpose must not consume or validate the token.
  assert.equal(await consumeAuthToken(token, 'reset_password'), null);
  // Correct purpose consumes it once.
  const consumed = await consumeAuthToken(token, 'verify_email');
  assert.equal(consumed?.uid, reg.user.uid);
  assert.equal(await consumeAuthToken(token, 'verify_email'), null);

  // Expired tokens are rejected.
  const short = await createAuthToken(reg.user.uid, reg.user.email, 'reset_password', -1);
  assert.equal(await consumeAuthToken(short.token, 'reset_password'), null);

  // Cleanup removes expired sessions/tokens without touching live ones.
  const session = await createSession(reg.user.uid);
  const live = await createAuthToken(reg.user.uid, reg.user.email, 'verify_email', 60_000);
  await cleanupExpiredAuthRecords();
  assert.ok(await consumeAuthToken(live.token, 'verify_email'));
  assert.ok(session.token);
});

test('markEmailVerified promotes allow-listed (or first) accounts after verification', async () => {
  const reg = await registerUser({ email: 'listed@example.com', password: 'password123' });
  assert.equal(reg.ok, true);
  if (!reg.ok) return;
  // Simulate an unverified account (verification flow enabled).
  const { getDb } = await import('../server/store');
  await getDb().sql.run('UPDATE auth_users SET email_verified = 0, privilege = ?, platform_admin = 0 WHERE uid = ?', [
    'standard',
    reg.user.uid,
  ]);
  process.env.THREADGLASS_PLATFORM_ADMINS = 'listed@example.com';
  try {
    // Not promoted while unverified.
    const before = await getUserByUid(reg.user.uid);
    assert.equal(before?.platformAdmin, false);
    const verified = await markEmailVerified(reg.user.uid);
    assert.equal(verified?.emailVerified, true);
    assert.equal(verified?.platformAdmin, true);
    assert.equal(verified?.privilege, 'admin');
  } finally {
    delete process.env.THREADGLASS_PLATFORM_ADMINS;
  }
});

test('add-on catalog has explicit pricing, bounds and identity pack units', () => {
  assert.deepEqual(BILLING_ADDON_ORDER, ['seats', 'identities', 'workspaces']);
  for (const key of BILLING_ADDON_ORDER) {
    assert.ok(BILLING_ADDONS[key].unitUsdCents > 0, `${key} must not be free`);
  }
  const seats = getBillingAddonQuote('seats', 5, 'USD');
  assert.equal(seats.totalUsdCents, BILLING_ADDONS.seats.unitUsdCents * 5);
  assert.equal(seats.totalMinor, seats.totalUsdCents);
  assert.equal(seats.units, 5);

  const identities = getBillingAddonQuote('identities', 2, 'USD');
  assert.equal(identities.units, 2000);
  assert.equal(identities.totalUsdCents, BILLING_ADDONS.identities.unitUsdCents * 2);

  // Quantity is clamped to [1, maxQuantity].
  const clamped = getBillingAddonQuote('seats', BILLING_ADDONS.seats.maxQuantity + 1000, 'USD');
  assert.equal(clamped.quantity, BILLING_ADDONS.seats.maxQuantity);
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
