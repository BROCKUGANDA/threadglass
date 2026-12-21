import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf8');

test('Firestore rules enforce global default-deny safety net', () => {
  assert.match(rules, /match \/{document=\*\*} \{\s*allow read, write: if false;/);
});

test('Firestore rules contain no hardcoded personal admin emails and keep memberships server-only', () => {
  assert.doesNotMatch(rules, /request\.auth\.token\.email\s*==/);
  assert.match(rules, /match \/members\/\{memberId\}[\s\S]*allow create, update, delete: if false;/);
  assert.match(rules, /Tenant creation, plan assignment and membership provisioning are[\s\S]*allow create: if false;/);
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

test('Firestore rules enforce server-only evidence and auditLogs', () => {
  assert.match(rules, /match \/evidence\/\{evId\}[\s\S]*allow create, update, delete: if false;/);
  assert.match(rules, /match \/auditLogs\/\{logId\}[\s\S]*allow create, update, delete: if false;/);
  assert.match(rules, /match \/chainHeads\/\{headId\}[\s\S]*allow read, write: if false;/);
});

test('Firestore rules block CISO owner creation and owner revocation', () => {
  assert.match(rules, /Membership provisioning, role changes and revocation go through the/);
  assert.ok(
    !/isTenantEditor\(tenantId\)[\s\S]{0,200}integration_admin/.test(rules),
    'integration_admin must not be granted editor writes',
  );
});

test('Firestore rules enforce plan-gated writes and server-mediated PathSpec authoring', () => {
  assert.match(rules, /function isProfessionalOrHigher\(tenantId\)/);
  assert.match(rules, /match \/pathspecRules\/\{ruleId\}[\s\S]*allow create, update, delete: if false;/);
  assert.match(rules, /match \/simulations\/\{simId\}[\s\S]*isProfessionalOrHigher\(tenantId\)/);
  assert.match(rules, /match \/remediations\/\{remId\}[\s\S]*isProfessionalOrHigher\(tenantId\)/);
  assert.match(rules, /maxRetentionDaysForPlan\(data\.plan\)/);
});

test('Firestore rules allow remediation apply/verify/rollback transitions', () => {
  assert.match(rules, /existing\(\)\.status == 'approved'[\s\S]*incoming\(\)\.status in \['applied_sim', 'verified'\]/);
  assert.match(rules, /existing\(\)\.status in \['applied_sim', 'verified'\] &&[\s\S]*incoming\(\)\.status == 'rolled_back'/);
});

test('Cloud sync queries filter by tenantId and route audit appends through the server', async () => {
  const sync = fs.readFileSync('src/firebase/workspaceSync.ts', 'utf8');
  const server = fs.readFileSync('server.ts', 'utf8');
  assert.match(sync, /where\('tenantId', '==', tenantId\)/);
  assert.match(sync, /updateRemediationTransitionInCloud/);
  assert.match(sync, /\/api\/v1\/audit\/append/);
  assert.match(server, /collection\('chainHeads'\)/);
  assert.match(server, /runTransaction/);
});
