import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import { hmacSha256Hex, sha256Hex, timingSafeEqualHex } from './crypto';

test('sha256Hex matches NIST vectors and Node crypto', () => {
  assert.equal(
    sha256Hex('abc'),
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
  assert.equal(
    sha256Hex(''),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
  );
  assert.equal(
    sha256Hex('abcdbcdecdefdefgefghfghighijhijkijkljklmklmnlmnomnopnopq'),
    '248d6a61d20638b8e5c026930c3e6039a33ce45964ff2167f6ecedd419db06c1',
  );
  const long = 'a'.repeat(1000) + '✓ unicode payload';
  assert.equal(sha256Hex(long), createHash('sha256').update(long, 'utf8').digest('hex'));
});

test('hmacSha256Hex matches Node crypto and is key-dependent', () => {
  const key = 'super-secret-signing-key';
  const msg = '{"event":"posture.drift","timestamp":1700000000}';
  const expected = createHmac('sha256', key).update(msg).digest('hex');
  assert.equal(hmacSha256Hex(key, msg), expected);
  const otherKey = createHmac('sha256', 'different-key').update(msg).digest('hex');
  assert.notEqual(hmacSha256Hex(key, msg), otherKey);
  assert.equal(timingSafeEqualHex('abcd', 'abcd'), true);
  assert.equal(timingSafeEqualHex('abcd', 'abce'), false);
  assert.equal(timingSafeEqualHex('abc', 'abcd'), false);
});
