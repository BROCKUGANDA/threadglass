import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf8');

test('Firestore rules enforce global default-deny safety net', () => {
  assert.match(rules, /match \/{document=\*\*} \{\s*allow read, write: if false;/);
});

test('Firestore rules contain no hardcoded personal admin emails and protect owner role', () => {
  assert.doesNotMatch(rules, /request\.auth\.token\.email\s*==/);
  assert.match(rules, /existing\(\)\.role != 'owner' && incoming\(\)\.role != 'owner'/);
});

test('Firestore rules harden remediation transitions and prohibit self-approval', () => {
  assert.match(
    rules,
    /existing\(\)\.proposedBy == request\.auth\.uid[\s\S]*incoming\(\)\.status in \['proposed', 'simulated', 'in_review'\]/,
  );
  assert.match(rules, /incoming\(\)\.approvedBy == request\.auth\.uid/);
  assert.match(rules, /request\.auth\.uid != existing\(\)\.proposedBy/);
  assert.doesNotMatch(rules, /incoming\(\)\.status != 'approved'/);
  assert.match(rules, /incoming\(\)\.plan == existing\(\)\.plan \|\| isAdmin\(\)/);
});

test('Firestore rules enforce verified email, strict key checks, and PII isolation', () => {
  assert.match(rules, /request\.auth\.token\.email_verified == true/);
  assert.match(rules, /match \/private\/\{docId\}/);
  assert.match(rules, /isValidId\(/);
  assert.match(rules, /affectedKeys\(\)\.hasOnly\(/);
  assert.match(rules, /request\.auth\.uid != existing\(\)\.proposedBy/);
});

test('Firestore rules enforce append-only evidence and auditLogs', () => {
  assert.match(rules, /match \/evidence\/\{evId\}[\s\S]*allow update, delete: if false;/);
  assert.match(rules, /match \/auditLogs\/\{logId\}[\s\S]*allow update, delete: if false;/);
});

test('Firestore rules block CISO owner creation and owner revocation', () => {
  assert.match(rules, /incoming\(\)\.role != 'owner' \|\| tenantRole\(tenantId\) == 'owner'/);
  assert.match(rules, /existing\(\)\.role != 'owner' \|\| isAdmin\(\) \|\| request\.auth\.uid == existing\(\)\.uid/);
  assert.ok(
    !/isTenantEditor\(tenantId\)[\s\S]{0,200}integration_admin/.test(rules),
    'integration_admin must not be granted editor writes',
  );
});

test('Firestore rules allow remediation apply/verify/rollback transitions', () => {
  assert.match(rules, /existing\(\)\.status == 'approved'[\s\S]*incoming\(\)\.status in \['applied_sim', 'verified'\]/);
  assert.match(rules, /existing\(\)\.status in \['applied_sim', 'verified'\] &&[\s\S]*incoming\(\)\.status == 'rolled_back'/);
});

test('Cloud sync queries filter by tenantId and persist remediation transitions', async () => {
  const sync = fs.readFileSync('src/firebase/workspaceSync.ts', 'utf8');
  assert.match(sync, /where\('tenantId', '==', tenantId\)/);
  assert.match(sync, /updateRemediationTransitionInCloud/);
  assert.match(sync, /runTransaction|writeBatch/);
});
