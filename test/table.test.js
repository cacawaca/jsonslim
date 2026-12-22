import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fromTable, toTable } from '../src/index.js';
import { SEED, randomJson, randomizer } from './random.js';

const records = (n, make) => JSON.stringify(Array.from({ length: n }, (_, i) => make(i)));

test('round trip gives back the same text for random JSON', () => {
  const r = randomizer(SEED);
  let tables = 0;
  for (let i = 0; i < 15000; i++) {
    const json = randomJson(r);
    const table = toTable(json, { lines: false });
    tables += table.tables.length;
    assert.equal(fromTable(table.text), json, `SEED=${SEED} input: ${JSON.stringify(json)}`);
    assert.equal(fromTable(table.text.replaceAll('\n', '\r\n')), json, `CRLF, SEED=${SEED} input: ${JSON.stringify(json)}`);
  }
  assert.ok(tables > 1000, `only ${tables} tables were built, so this test proves little`);
});

test('round trip of JSON Lines', () => {
  const r = randomizer(SEED + 1);
  for (let i = 0; i < 2000; i++) {
    const text = Array.from({ length: 1 + r.int(8) }, () => randomJson(r)).join('\n');
    assert.equal(fromTable(toTable(text, { lines: true }).text), text, `SEED=${SEED} input: ${JSON.stringify(text)}`);
  }
});

test('null, missing, empty string and look-alikes stay different', () => {
  const json = '[{"a":null,"b":"null"},{"b":""},{"a":"1","b":1},{"a":true,"b":"true"},{"a":1.50,"b":"1.50"},{"a":12345678901234567890,"b":"x"}]';
  const { text } = toTable(json);
  assert.deepEqual(text.split('\n').slice(3, -1), ['a|b', 'null|"null"', '|""', '"1"|1', 'true|"true"', '1.50|"1.50"', '12345678901234567890|x']);
  assert.equal(fromTable(text), json);
});

test('finds tables inside a document and leaves the rest as JSON', () => {
  const json = `{"total":3,"users":${records(3, (i) => ({ id: i, name: `user ${i}` }))},"tags":["a","b"]}`;
  const { text, tables } = toTable(json);
  assert.deepEqual(tables, [{ path: 'users', rows: 3, columns: 2 }]);
  assert.match(text, /^\{"total":3,"users":#1,"tags":\["a","b"\]\}$/m);
  assert.equal(fromTable(text), json);
});

test('does not build a table that would be longer than the JSON', () => {
  const sparse = records(10, (i) => ({ [`only_here_${i}`]: 1 }));
  assert.equal(toTable(sparse).tables.length, 0);
  assert.equal(fromTable(toTable(sparse).text), sparse);
  assert.equal(toTable('[1,2,3]').tables.length, 0);
});

test('a damaged table is an error, not wrong data', () => {
  const { text } = toTable(records(3, (i) => ({ id: i, name: `n${i}` })));
  const lines = text.split('\n');
  assert.throws(() => fromTable(lines.toSpliced(5, 1).join('\n')), /Expected 3 rows, found 2/);
  assert.throws(() => fromTable(text.replace('1|n1', '1|n1|extra')), /Expected 2 cells, found 3/);
  assert.throws(() => fromTable(`${text}3|n3\n`), /Expected "#2 rows=/);
  assert.throws(() => fromTable('id|name\n1|a\n'), /Not a jsonslim table/);
  assert.throws(() => fromTable(lines.slice(0, 2).join('\n')), /Table #1 is missing/);
});
