import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const rules = fs.readFileSync('firestore.rules', 'utf8');

test('Firestore rules enforce global default-deny safety net', () => {
  assert.match(rules, /match \/{document=\*\*} \{\s*allow read, write: if false;/);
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
