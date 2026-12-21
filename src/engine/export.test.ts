import test from 'node:test';
import assert from 'node:assert/strict';
import { csvCell, rowsToCsv, rowsToCsvWithBom } from './export';

test('csvCell escapes quotes, commas, and newlines', () => {
  assert.equal(csvCell('plain'), 'plain');
  assert.equal(csvCell('a,b'), '"a,b"');
  assert.equal(csvCell('say "hi"'), '"say ""hi"""');
  assert.equal(csvCell('line1\nline2'), '"line1\nline2"');
  assert.equal(csvCell(null), '');
  assert.equal(csvCell(42), '42');
});

test('csvCell neutralizes spreadsheet formula injection', () => {
  assert.equal(csvCell('=CMD("calc")'), `"'=CMD(""calc"")"`);
  assert.equal(csvCell('+SUM(A1:A9)'), `'+SUM(A1:A9)`);
  assert.equal(csvCell('-2+3'), `'-2+3`);
  assert.equal(csvCell('@import'), `'@import`);
  assert.equal(csvCell('\t=1+1'), `'\t=1+1`);
  assert.equal(csvCell('  padded'), '"  padded"');
  // Control characters are stripped so cells stay single-line.
  assert.equal(csvCell('a\u0000b'), 'ab');
});

test('rowsToCsv joins rows with CRLF and optionally prepends a UTF-8 BOM', () => {
  const csv = rowsToCsv([
    ['id', 'name'],
    ['n1', 'Alice'],
  ]);
  assert.equal(csv, 'id,name\r\nn1,Alice');
  assert.equal(rowsToCsvWithBom([['a']]).charCodeAt(0), 0xfeff);
});
