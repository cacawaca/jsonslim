import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describe, overview, parse, sample, shape, stringify, toPlain } from '../src/index.js';

const text = (json, options) => describe(shape(typeof json === 'string' ? json : JSON.stringify(json)), options);
const list = (n, make) => Array.from({ length: n }, (_, i) => make(i));

test('optional keys, nulls and mixed types', () => {
  const out = text([{ a: 1, b: null }, { a: 'x' }, { a: 2, b: 5 }, { a: 3 }]);
  assert.match(out, /^array of 4 \{/);
  assert.match(out, /a: string "x" \| int 1\.\.3$/m);
  assert.match(out, /b\?: int 5 \| null \(50%\) \/\/ in 50%$/m);
});

test('few distinct strings become an enum, many do not', () => {
  assert.equal(text(['a', 'b', 'a', 'b']), 'array of 4 "a" | "b"');
  assert.match(text(['a', 'b', 'c']), /string, 1 chars, e\.g\. "a"/);
  assert.match(text(list(100, (i) => `v${i % 9}`)), /string, 2 chars/);
  assert.match(text(list(100, (i) => `v${i % 8}`)), /"v0" \| .*"v7"$/);
});

test('number ranges keep digits beyond 2^53 and are ordered exactly', () => {
  assert.equal(text('[9007199254740993,9007199254740992,9007199254740995]'), 'array of 3 int 9007199254740992..9007199254740995 (beyond 2^53: loses digits in JavaScript)');
  assert.equal(text('[1.5,-2,3]'), 'array of 3 number -2..3');
  assert.doesNotMatch(text('[9007199254740991]'), /beyond/);
});

test('string formats need every value to match', () => {
  assert.match(text(['2024-01-02', '2023-05-06', '2025-01-01']), /date string "2023-05-06"\.\."2025-01-01"/);
  assert.doesNotMatch(text(['2024-01-02', 'soon', '2025-01-01']), /date/);
  assert.doesNotMatch(text(['express@1.0.0', 'express@1.0.1', 'express@2.0.0']), /email/);
  assert.match(text(['1', '22', '3.5']), /numeric string/);
});

test('an object keyed by id is described once; a wide record is not', () => {
  const byId = Object.fromEntries(list(50, (i) => [`u_${i}`, { name: `n${i}`, age: i }]));
  assert.match(text(byId), /\[50 different keys, e\.g\. "u_0"\]: \{\n {4}name: string.*\n {4}age: int 0\.\.49/);
  const wide = list(3, () => Object.fromEntries(list(50, (i) => [`c${i}`, i])));
  assert.match(text(wide, { maxKeys: 60 }), /c49: int 49/);
  assert.match(text(wide), /… 10 more keys/);
});

test('huge dictionaries keep correct totals when they collapse', () => {
  const plain = toPlain(shape(JSON.stringify(list(2, (k) => Object.fromEntries(list(1500, (i) => [`k${k}_${i}`, i]))))));
  const { dictionary } = plain.array.items.object;
  assert.equal(dictionary.distinctKeys, 3000);
  assert.deepEqual(dictionary.values.number, { count: 3000, integers: 3000, unsafeIntegers: 0, min: '0', max: '1499' });
});

test('__proto__ is an ordinary key, duplicate keys are reported', () => {
  assert.match(text('[{"__proto__":1},{"__proto__":2}]'), /__proto__: int 1\.\.2/);
  assert.match(text('{"a":1,"a":2}'), /has duplicate keys/);
  assert.doesNotMatch(text('{"a":1,"b":2}'), /duplicate/);
});

test('sample keeps real items and prefers those that show rare keys', () => {
  const items = list(1000, (i) => (i === 777 ? { id: i, rare: true } : { id: i }));
  const { value, cuts } = sample(parse(JSON.stringify({ items })).root, { items: 3 });
  const kept = JSON.parse(stringify(value)).items;
  assert.equal(kept.length, 3);
  for (const item of kept) assert.deepEqual(item, items[item.id]);
  assert.ok(kept.some((item) => item.rare));
  assert.deepEqual(cuts, [{ path: 'items', kept: 3, total: 1000 }]);
});

test('sample of short data changes nothing', () => {
  const json = '{"a":[1,2,3],"b":"text","c":1.0}';
  assert.equal(stringify(sample(parse(json).root, { items: 3 }).value), json);
});

test('long strings are cut without splitting an emoji', () => {
  const { value } = sample(`${'a'.repeat(9)}😀tail`, { maxString: 10 });
  assert.equal(value, `${'a'.repeat(9)}… (+6 chars)`);
});

test('overview shows the shape and items of nested arrays', () => {
  const out = overview(parse(JSON.stringify({ meta: 1, data: { rows: list(10, (i) => ({ i })) } })).root);
  assert.match(out, /rows: array of 10 \{/);
  assert.match(out, /2 of 10 real items of data\.rows:\n\{"i":0\}\n\{"i":9\}/);
});
