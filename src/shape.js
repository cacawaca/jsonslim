import { Obj, isNumber, lexeme, parse } from './parse.js';

const ENUM_VALUES = 8;
const ENUM_LENGTH = 40;
const EXAMPLE_LENGTH = 60;
// Past this many different keys an object is data used as a dictionary, and per-key statistics would eat memory.
const DICTIONARY_KEYS = 1000;

const FORMATS = {
  'date-time': /^\d{4}-\d\d-\d\d[T ]\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:?\d\d)?$/,
  date: /^\d{4}-\d\d-\d\d$/,
  uuid: /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/i,
  url: /^https?:\/\/\S+$/,
  email: /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/i,
  number: /^-?\d+(?:\.\d+)?$/,
};

const createShape = () => ({ count: 0, nulls: 0, bools: null, numbers: null, strings: null, arrays: null, objects: null });

/** Collect statistics about a parsed value. Give it the root from `parse()`, or JSON text. */
export function shape(source) {
  const root = typeof source === 'string' ? parse(source).root : source;
  const node = createShape();
  add(node, root, new WeakSet());
  return node;
}

function add(node, value, checkedKeys) {
  node.count++;
  if (value === null) node.nulls++;
  else if (typeof value === 'string') addString(node, value);
  else if (typeof value === 'boolean') (node.bools ??= { true: 0, false: 0 })[value]++;
  else if (isNumber(value)) addNumber(node, value);
  else if (Array.isArray(value)) addArray(node, value, checkedKeys);
  else addObject(node, value, checkedKeys);
}

const isInteger = (raw) => /^-?\d+$/.test(raw);

// Doubles cannot order integers beyond 2^53, so those are compared as BigInt.
export function compareNumbers(a, b) {
  if (typeof a === 'number' && typeof b === 'number') return a - b;
  const [x, y] = [lexeme(a), lexeme(b)];
  if (isInteger(x) && isInteger(y)) return BigInt(x) < BigInt(y) ? -1 : BigInt(x) > BigInt(y) ? 1 : 0;
  return Number(x) - Number(y) || 0;
}

function addNumber(node, value) {
  const s = (node.numbers ??= { count: 0, integers: 0, unsafe: 0, min: value, max: value });
  s.count++;
  const whole = typeof value === 'number' ? Number.isInteger(value) : isInteger(value.raw);
  if (whole) s.integers++;
  if (whole && !Number.isSafeInteger(Number(lexeme(value)))) s.unsafe++;
  if (compareNumbers(value, s.min) < 0) s.min = value;
  if (compareNumbers(value, s.max) > 0) s.max = value;
}

function addString(node, value) {
  const s = (node.strings ??= { count: 0, minLength: Infinity, maxLength: 0, values: new Map(), formats: Object.keys(FORMATS), min: value, max: value });
  s.count++;
  s.minLength = Math.min(s.minLength, value.length);
  s.maxLength = Math.max(s.maxLength, value.length);
  if (s.formats.length) s.formats = s.formats.filter((f) => value.length < 500 && FORMATS[f].test(value));
  if (value < s.min) s.min = value;
  if (value > s.max) s.max = value;
  // One more than an enum may have, so that "too many" can be told from "exactly the limit".
  if (s.values.has(value) || s.values.size <= ENUM_VALUES) s.values.set(value, (s.values.get(value) ?? 0) + 1);
}

function addArray(node, value, checkedKeys) {
  const s = (node.arrays ??= { count: 0, minLength: Infinity, maxLength: 0, items: createShape() });
  s.count++;
  s.minLength = Math.min(s.minLength, value.length);
  s.maxLength = Math.max(s.maxLength, value.length);
  for (const item of value) add(s.items, item, checkedKeys);
}

function addObject(node, value, checkedKeys) {
  const s = (node.objects ??= { count: 0, duplicateKeys: 0, keys: new Map(), dictionary: null });
  s.count++;
  if (!checkedKeys.has(value.keys)) {
    if (new Set(value.keys).size === value.keys.length) checkedKeys.add(value.keys);
    else s.duplicateKeys++;
  }
  value.keys.forEach((key, i) => {
    if (s.dictionary) { addToDictionary(s.dictionary, key, value.values[i], checkedKeys); return; }
    let child = s.keys.get(key);
    if (!child) s.keys.set(key, child = createShape());
    add(child, value.values[i], checkedKeys);
    if (s.keys.size > DICTIONARY_KEYS) s.dictionary = toDictionary(s.keys);
  });
}

function toDictionary(keys) {
  const dictionary = { keys: new Set(keys.keys()), values: createShape() };
  for (const child of keys.values()) merge(dictionary.values, child);
  return dictionary;
}

function addToDictionary(dictionary, key, value, checkedKeys) {
  dictionary.keys.add(key);
  add(dictionary.values, value, checkedKeys);
}

function merge(into, from) {
  into.count += from.count;
  into.nulls += from.nulls;
  if (from.bools) {
    into.bools ??= { true: 0, false: 0 };
    into.bools.true += from.bools.true;
    into.bools.false += from.bools.false;
  }
  if (from.numbers) mergeNumbers(into, from.numbers);
  if (from.strings) mergeStrings(into, from.strings);
  if (from.arrays) {
    into.arrays ??= { count: 0, minLength: Infinity, maxLength: 0, items: createShape() };
    mergeLengths(into.arrays, from.arrays);
    merge(into.arrays.items, from.arrays.items);
  }
  if (from.objects) mergeObjects(into, from.objects);
}

function mergeLengths(into, from) {
  into.count += from.count;
  into.minLength = Math.min(into.minLength, from.minLength);
  into.maxLength = Math.max(into.maxLength, from.maxLength);
}

function mergeNumbers(node, from) {
  const s = (node.numbers ??= { count: 0, integers: 0, unsafe: 0, min: from.min, max: from.max });
  s.count += from.count;
  s.integers += from.integers;
  s.unsafe += from.unsafe;
  if (compareNumbers(from.min, s.min) < 0) s.min = from.min;
  if (compareNumbers(from.max, s.max) > 0) s.max = from.max;
}

function mergeStrings(node, from) {
  const s = (node.strings ??= { count: 0, minLength: Infinity, maxLength: 0, values: new Map(), formats: from.formats, min: from.min, max: from.max });
  mergeLengths(s, from);
  s.formats = s.formats.filter((f) => from.formats.includes(f));
  if (from.min < s.min) s.min = from.min;
  if (from.max > s.max) s.max = from.max;
  for (const [value, n] of from.values) {
    if (s.values.has(value) || s.values.size <= ENUM_VALUES) s.values.set(value, (s.values.get(value) ?? 0) + n);
  }
}

function mergeObjects(node, from) {
  const s = (node.objects ??= { count: 0, duplicateKeys: 0, keys: new Map(), dictionary: null });
  s.count += from.count;
  s.duplicateKeys += from.duplicateKeys;
  if (from.dictionary && !s.dictionary) s.dictionary = toDictionary(s.keys);
  if (s.dictionary) {
    const other = from.dictionary ?? toDictionary(from.keys);
    for (const key of other.keys) s.dictionary.keys.add(key);
    merge(s.dictionary.values, other.values);
    return;
  }
  for (const [key, child] of from.keys) {
    if (!s.keys.has(key)) s.keys.set(key, createShape());
    merge(s.keys.get(key), child);
  }
  if (s.keys.size > DICTIONARY_KEYS) s.dictionary = toDictionary(s.keys);
}

// --- Presentation -----------------------------------------------------------------------------------------------

const count = (n) => n.toLocaleString('en-US');
const range = (min, max) => (min === max ? count(min) : `${count(min)}..${count(max)}`);

export function clip(text, max) {
  if (text.length <= max) return text;
  let end = max;
  if (/[\ud800-\udbff]/.test(text[end - 1])) end--;
  return text.slice(0, end);
}

const quote = (text, max) => {
  const short = clip(text, max);
  return JSON.stringify(short) + (short.length < text.length ? '…' : '');
};

const keyName = (key) => (/^[\p{L}_$][\p{L}\p{N}_$-]*$/u.test(key) ? key : JSON.stringify(key));

/** Shape -> short TypeScript-like text. `maxKeys` is how many keys an object may list before it is cut. */
export function describe(node, { maxKeys = 40, indent = '' } = {}) {
  const parts = [];
  if (node.objects) parts.push(describeObjects(node.objects, maxKeys, indent));
  if (node.arrays) parts.push(describeArrays(node.arrays, maxKeys, indent));
  if (node.strings) parts.push(describeStrings(node.strings));
  if (node.numbers) parts.push(describeNumbers(node.numbers));
  if (node.bools) parts.push(node.bools.true && node.bools.false ? 'boolean' : `boolean (always ${node.bools.true > 0})`);
  if (node.nulls) parts.push('null' + (parts.length ? ` (${percent(node.nulls, node.count)})` : ''));
  return parts.join(' | ') || 'nothing';
}

function percent(n, of) {
  const p = (100 * n) / of;
  return p < 1 ? '<1%' : p > 99 && n < of ? '>99%' : `${Math.round(p)}%`;
}

function describeNumbers(s) {
  const type = s.integers === s.count ? 'int' : 'number';
  const span = compareNumbers(s.min, s.max) === 0 ? lexeme(s.min) : `${lexeme(s.min)}..${lexeme(s.max)}`;
  return `${type} ${span}${s.unsafe ? ' (beyond 2^53: loses digits in JavaScript)' : ''}`;
}

function describeStrings(s) {
  const values = [...s.values.keys()];
  const isEnum = values.length <= ENUM_VALUES && s.count >= values.length * 2 && s.maxLength <= ENUM_LENGTH;
  if (isEnum) return values.map((v) => JSON.stringify(v)).join(' | ');
  if (s.count === 1) return `string ${quote(values[0], EXAMPLE_LENGTH)}${s.maxLength > EXAMPLE_LENGTH ? ` (${count(s.maxLength)} chars)` : ''}`;
  const [format] = s.formats;
  if (format === 'date' || format === 'date-time') return `${format} string "${s.min}".."${s.max}"`;
  const example = values.find((v) => v.trim()) ?? '';
  return `${format === 'number' ? 'numeric string' : format ? `${format} string` : 'string'}, ${range(s.minLength, s.maxLength)} chars, e.g. ${quote(example, EXAMPLE_LENGTH)}`;
}

function describeArrays(s, maxKeys, indent) {
  if (!s.maxLength) return 'empty array';
  return `array of ${range(s.minLength, s.maxLength)} ${describe(s.items, { maxKeys, indent })}`;
}

function describeObjects(s, maxKeys, indent) {
  const inner = `${indent}  `;
  const notes = s.duplicateKeys ? ' // has duplicate keys' : '';
  const dictionary = s.dictionary ?? (isDictionary(s, maxKeys) ? toDictionary(s.keys) : null);
  if (dictionary) {
    const [example] = dictionary.keys;
    return `{${notes}\n${inner}[${count(dictionary.keys.size)} different keys, e.g. ${quote(example, ENUM_LENGTH)}]: ${describe(dictionary.values, { maxKeys, indent: inner })}\n${indent}}`;
  }
  if (!s.keys.size) return '{}';
  const lines = [...s.keys].slice(0, maxKeys).map(([key, child]) => {
    const missing = s.count - child.count;
    const optional = missing > 0 ? '?' : '';
    return `${inner}${keyName(key)}${optional}: ${describe(child, { maxKeys, indent: inner })}${optional && ` // in ${percent(child.count, s.count)}`}`;
  });
  if (s.keys.size > maxKeys) lines.push(`${inner}… ${count(s.keys.size - maxKeys)} more keys (--max-keys)`);
  return `{${notes}\n${lines.join('\n')}\n${indent}}`;
}

// Objects keyed by id ({"u_1": {...}, "u_2": {...}}): many keys, each rare, and all values of one kind.
function isDictionary(s, maxKeys) {
  if (s.keys.size <= Math.min(maxKeys, 20)) return false;
  const children = [...s.keys.values()];
  const presence = children.reduce((sum, c) => sum + c.count, 0) / (children.length * s.count);
  if (s.count > 1 && presence > 0.5) return false;
  const kinds = new Set(children.map(kindOf));
  kinds.delete('nulls');
  if (kinds.size !== 1) return false;
  if (!kinds.has('objects')) return true;
  const merged = createShape();
  children.forEach((c) => merge(merged, c));
  if (merged.objects.dictionary) return true;
  const shared = [...merged.objects.keys.values()].filter((c) => c.count >= merged.objects.count / 2);
  return shared.length > 0;
}

const kindOf = (node) => ['bools', 'numbers', 'strings', 'arrays', 'objects', 'nulls'].filter((k) => node[k] && (k !== 'nulls' || node.nulls === node.count)).join('+');

/** Shape -> plain data for `--json`. Keys are listed as pairs, so any key name and order survives. */
export function toPlain(node) {
  const plain = { count: node.count };
  if (node.nulls) plain.nulls = node.nulls;
  if (node.bools) plain.boolean = { ...node.bools };
  if (node.numbers) {
    const { count: n, integers, unsafe, min, max } = node.numbers;
    plain.number = { count: n, integers, unsafeIntegers: unsafe, min: lexeme(min), max: lexeme(max) };
  }
  if (node.strings) {
    const { count: n, minLength, maxLength, formats, values } = node.strings;
    plain.string = { count: n, minLength, maxLength, format: formats[0] ?? null };
    if (values.size <= ENUM_VALUES) plain.string.values = [...values].map(([value, times]) => ({ value: shortValue(value), count: times }));
  }
  if (node.arrays) {
    const { count: n, minLength, maxLength, items } = node.arrays;
    plain.array = { count: n, minLength, maxLength, items: toPlain(items) };
  }
  if (node.objects) {
    const { count: n, duplicateKeys, keys, dictionary } = node.objects;
    plain.object = { count: n, duplicateKeys };
    if (dictionary) plain.object.dictionary = { distinctKeys: dictionary.keys.size, values: toPlain(dictionary.values) };
    else plain.object.keys = [...keys].map(([key, child]) => ({ key, optional: child.count < n, ...toPlain(child) }));
  }
  return plain;
}

const shortValue = (value) => (value.length > 200 ? `${clip(value, 200)}…` : value);
