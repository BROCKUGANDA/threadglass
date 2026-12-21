import test from 'node:test';
import assert from 'node:assert/strict';
import {
  verifyAuditChain,
  verifyEvidenceChain,
  verifyTamperEvidentChain,
  summarizeChainVerification,
} from './integrity';
import { buildSeedEvidenceAndAudit } from './seed';

test('seed evidence and audit chains verify with recomputed payload digests', () => {
  const { evidence, audit } = buildSeedEvidenceAndAudit();
  // Canonical order is newest-first with the tip at index 0.
  assert.equal(evidence[0].id, 'ev-005');
  assert.equal(evidence[evidence.length - 1].prevHash, 'GENESIS');
  assert.equal(audit[0].id, 'audit-003');

  const evResult = verifyEvidenceChain(evidence);
  assert.equal(evResult.valid, true);
  assert.equal(evResult.recordsChecked, 5);
  assert.equal(evResult.verifiedPayloads, 5);
  assert.equal(evResult.linkageOnly, 0);
  assert.equal(evResult.issues.length, 0);
  assert.match(summarizeChainVerification(evResult), /Chain intact/);

  const auditResult = verifyAuditChain(audit);
  assert.equal(auditResult.valid, true);
  assert.equal(auditResult.recordsChecked, 3);
});

test('tampering with record content or chain linkage is detected', () => {
  const { evidence } = buildSeedEvidenceAndAudit();
  const tamperedContent = evidence.map((e) =>
    e.id === 'ev-002' ? { ...e, summary: 'Attacker edited the observation summary.' } : e,
  );
  const contentResult = verifyEvidenceChain(tamperedContent);
  assert.equal(contentResult.valid, false);
  assert.ok(contentResult.issues.some((i) => i.code === 'payload_mismatch'));
  assert.match(summarizeChainVerification(contentResult), /integrity failure/i);

  const brokenLink = evidence.map((e) =>
    e.id === 'ev-004' ? { ...e, prevHash: 'tg-deadbeefdeadbeef' } : e,
  );
  const linkResult = verifyEvidenceChain(brokenLink);
  assert.equal(linkResult.valid, false);
  assert.ok(linkResult.issues.some((i) => i.code === 'broken_link' && i.recordId === 'ev-004'));

  const tamperedHash = evidence.map((e) =>
    e.id === 'ev-005' ? { ...e, hash: 'tg-0000000000000000' } : e,
  );
  const hashResult = verifyEvidenceChain(tamperedHash);
  assert.equal(hashResult.valid, false);
  assert.ok(hashResult.issues.some((i) => i.code === 'payload_mismatch'));
});

test('retention-trimmed chains verify their retained segment when explicitly allowed', () => {
  const { evidence } = buildSeedEvidenceAndAudit();
  const trimmed = evidence.slice(0, 2); // newest two, oldest now references dropped record
  assert.equal(verifyEvidenceChain(trimmed).valid, false);
  const allowed = verifyEvidenceChain(trimmed, { allowTruncatedHead: true });
  assert.equal(allowed.valid, true);
  assert.equal(allowed.truncatedHead, true);
  assert.equal(allowed.recordsChecked, 2);
  assert.match(summarizeChainVerification(allowed), /retention cap/);
});

test('chain verification handles empty, legacy, and oldest-first inputs safely', () => {
  const empty = verifyTamperEvidentChain([]);
  assert.equal(empty.valid, true);
  assert.equal(empty.recordsChecked, 0);
  assert.match(summarizeChainVerification(empty), /empty/i);

  const legacy = [
    { id: 'a', hash: 'tg-1', prevHash: 'GENESIS' },
    { id: 'b', hash: 'tg-2', prevHash: 'tg-1' },
  ];
  const legacyResult = verifyTamperEvidentChain(legacy, { direction: 'oldest-first' });
  assert.equal(legacyResult.valid, true);
  assert.equal(legacyResult.linkageOnly, 2);
  assert.equal(legacyResult.verifiedPayloads, 0);

  const nullish = verifyTamperEvidentChain(null as unknown as []);
  assert.equal(nullish.valid, true);
});
