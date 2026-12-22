// Seeded generator: a failing run prints its seed, and SEED=<n> node --test repeats it.
export const SEED = Number(process.env.SEED ?? Date.now() % 1e9);

export function randomizer(seed) {
  let state = seed >>> 0;
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (n) => Math.floor(next() * n);
  const pick = (list) => list[int(list.length)];
  return { next, int, pick, chance: (p) => next() < p };
}

const STRINGS = ['', ' ', 'a', 'Ann', '=x', '=', '#1', '#1 rows=2', '1', '-1', '007', '1.0', '1e5', 'true', 'null', 'NULL', '|', 'a|b', '"', '"q"', "it's", '\\', 'C:\\new\\table',
  '{', '[1]', '\n', 'a\nb', 'a\r', '\r\n', '\t', '\u0000', '\u007f', '\u2028', '\ufeff', '\ufefftext', '\u00a0x', 'Привет', '日本語', '👩‍👩‍👧', '\ud83d', '\udc00x', 'line one, line two', 'jsonslim table v1'];
const KEYS = ['id', 'name', 'x y', '10', '2', '1', '', '__proto__', 'constructor', 'toString', 'a|b', '=k', '"', 'ключ', 'длина\n', '\ud800', 'null', 'k\r'];
const NUMBERS = ['0', '-0', '1', '-7', '1.0', '1.50', '0.1', '1e3', '1E+3', '1e-7', '1e21', '1e400', '9007199254740993', '-12345678901234567890', '3.141592653589793238', '0.30000000000000004', '100000000000000000000000'];

/** Minified JSON text, written by hand so that no JS object can reorder keys or change a number. */
export function randomJson(r, depth = 0) {
  const kind = r.int(depth > 3 ? 4 : 7);
  if (kind === 0) return r.pick(['true', 'false', 'null']);
  if (kind === 1) return r.chance(0.5) ? r.pick(NUMBERS) : String(r.int(1000));
  if (kind <= 3) return JSON.stringify(r.pick(STRINGS) + (r.chance(0.2) ? r.pick(STRINGS) : ''));
  if (kind === 4) return `[${Array.from({ length: r.int(4) }, () => randomJson(r, depth + 1)).join(',')}]`;
  if (kind === 5) return randomObject(r, Array.from({ length: r.int(5) }, () => r.pick(KEYS)), depth);
  return randomRecords(r, depth);
}

function randomObject(r, keys, depth) {
  return `{${keys.map((k) => `${JSON.stringify(k)}:${randomJson(r, depth + 1)}`).join(',')}}`;
}

// Mostly regular records, with missing keys, other key orders, duplicate keys and foreign items mixed in.
function randomRecords(r, depth) {
  const columns = Array.from({ length: 1 + r.int(5) }, () => r.pick(KEYS));
  return `[${Array.from({ length: r.int(12) }, () => {
    if (r.chance(0.05)) return randomJson(r, depth + 1);
    const keys = columns.filter(() => r.chance(0.9));
    return randomObject(r, r.chance(0.1) ? keys.reverse() : keys, depth + 1);
  }).join(',')}]`;
}
