import { test } from 'node:test';
import assert from 'node:assert/strict';
import { parse, select, stringify } from '../src/index.js';
import { SEED, randomJson, randomizer } from './random.js';

const accepts = (fn) => { try { fn(); return true; } catch { return false; } };

test('keeps number spelling, key order, duplicate keys and __proto__', () => {
  for (const json of ['[1.0,1e3,-0,12345678901234567890,1e400]', '{"2":1,"1":2}', '{"a":1,"a":2}', '{"__proto__":{"x":1}}', '["\\ud800"]']) {
    assert.equal(stringify(parse(json).root), json);
  }
});

test('accepts and rejects exactly what JSON.parse does', () => {
  const r = randomizer(SEED);
  const noise = ['"', '\\', '{', '}', '[', ']', ',', ':', '0', '-', '.', 'e', ' ', '\n', '\t', 'n', 'u', '\u0001', '\u00a0', '\ufeff'];
  for (let i = 0; i < 20000; i++) {
    let json = randomJson(r);
    for (let k = r.int(3); k > 0; k--) {
      const at = r.int(json.length + 1);
      json = json.slice(0, at) + (r.chance(0.6) ? r.pick(noise) : '') + json.slice(at + r.int(2));
    }
    const expected = accepts(() => JSON.parse(json));
    assert.equal(accepts(() => parse(json, { lines: false })), expected, `SEED=${SEED} input: ${JSON.stringify(json)}`);
    // toString first: JSON.parse of our output must give what JSON.parse of the input gives.
    if (expected) assert.deepEqual(JSON.parse(stringify(parse(json).root)), JSON.parse(json), `SEED=${SEED} input: ${JSON.stringify(json)}`);
  }
});

test('errors point at line and column', () => {
  assert.throws(() => parse('{\n  "a": 1,\n  "b": oops\n}'), /Unexpected "o" at line 3, column 8/);
  assert.throws(() => parse('[1, 2'), /Unexpected end of JSON at line 1, column 6/);
  assert.throws(() => parse(''), /Unexpected end/);
});

test('very deep nesting is a clear error, not a stack overflow', () => {
  assert.throws(() => parse('['.repeat(100000)), /Nested deeper than 1000 levels/);
});

test('JSON Lines are detected; garbage after a document is not taken for them', () => {
  assert.deepEqual(parse('{"a":1}\r\n\r\n{"a":2}\r\n').root.length, 2);
  assert.equal(parse('{"a":1}\n').lines, false);
  assert.equal(parse('{"a":1}\n', { lines: true }).lines, true);
  assert.throws(() => parse('{"a":1} {"a":2}'), /Unexpected "{"/);
  assert.throws(() => parse('{"a":1}\n}'), /line 2/);
});

test('select follows dotted paths and JSON Pointers', () => {
  const { root } = parse('{"a":[{"b.c":1},{"x/y":2}]}');
  assert.equal(select(root, '/a/0/b.c'), 1);
  assert.equal(select(root, '/a/1/x~1y'), 2);
  assert.throws(() => select(root, 'a.7'), /no "7" there/);
  assert.throws(() => select(root, 'a.length'), /not found/);
});
