import { Obj } from './parse.js';
import { clip } from './shape.js';

/**
 * Cut every long array down to a few real items and every long string to its start.
 * @returns {{ value: any, cuts: { path: string, kept: number, total: number }[] }}
 */
export function sample(root, { items = 3, maxString = 200 } = {}) {
  const cuts = [];
  const walk = (value, path) => {
    if (typeof value === 'string') return shorten(value, maxString);
    if (Array.isArray(value)) {
      const kept = pick(value, items);
      if (kept.length < value.length) cuts.push({ path: path || '(root)', kept: kept.length, total: value.length });
      return kept.map((v) => walk(v, `${path}[]`));
    }
    if (value instanceof Obj) return new Obj(value.keys, value.values.map((v, i) => walk(v, path ? `${path}.${value.keys[i]}` : value.keys[i])));
    return value;
  };
  return { value: walk(root, ''), cuts };
}

function shorten(text, max) {
  if (text.length <= max) return text;
  const start = clip(text, max);
  return `${start}… (+${text.length - start.length} chars)`;
}

/**
 * Pick n items in their original order. First come the items that show a key or a type not seen yet, so that rare
 * optional fields appear in the sample; the rest is spread evenly over the array.
 */
export function pick(array, n) {
  if (array.length <= n) return array;
  if (n <= 0) return [];
  const chosen = new Set([0]);
  const seen = new Set(features(array[0]));
  const byKind = new Map();
  array.forEach((item, i) => {
    const kind = features(item).join('\n');
    if (!byKind.has(kind)) byKind.set(kind, i);
  });
  const candidates = [...byKind].map(([kind, i]) => ({ i, features: kind.split('\n') }));
  while (chosen.size < n) {
    let best = null;
    let gain = 0;
    for (const c of candidates) {
      const fresh = c.features.filter((f) => !seen.has(f)).length;
      if (fresh > gain) [best, gain] = [c, fresh];
    }
    if (!best) break;
    chosen.add(best.i);
    best.features.forEach((f) => seen.add(f));
  }
  for (let k = 1; chosen.size < n; k++) {
    // Even spread; when a slot is taken, move on to the next free item.
    let i = Math.floor((k * (array.length - 1)) / Math.max(1, n - 1)) % array.length;
    while (chosen.has(i)) i = (i + 1) % array.length;
    chosen.add(i);
  }
  return [...chosen].sort((a, b) => a - b).map((i) => array[i]);
}

function typeOf(value) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return value.length ? 'array' : 'empty';
  if (value instanceof Obj) return 'object';
  return typeof value === 'object' ? 'number' : typeof value;
}

const features = (item) => (item instanceof Obj ? item.keys.map((k, i) => `${JSON.stringify(k)}:${typeOf(item.values[i])}`) : [typeOf(item)]);
