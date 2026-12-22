// A JSON parser that keeps what JSON.parse throws away: number spelling (1.0, 1e3, 12345678901234567890),
// key order for integer-like keys, duplicate keys and "__proto__".

const MAX_DEPTH = 1000;
const NUMBER = /-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?/y;

/** An object as parallel arrays. `keys` may be shared between neighbouring objects, so never mutate it. */
export class Obj {
  constructor(keys, values) { this.keys = keys; this.values = values; }
}

/** A number whose spelling a JS number would not reproduce. */
export class RawNumber {
  constructor(raw) { this.raw = raw; }
}

/** `#1` in a table document: a placeholder for table number 1. */
export class TableRef {
  constructor(id) { this.id = id; }
}

export class JsonError extends Error {
  constructor(message, text, pos) {
    const before = text.slice(0, pos);
    const line = before.split('\n').length;
    super(`${message} at line ${line}, column ${pos - before.lastIndexOf('\n')}`);
    this.name = 'JsonError';
    this.pos = pos;
  }
}

export class PathError extends Error {
  name = 'PathError';
}

export function toNumber(lexeme) {
  const n = Number(lexeme);
  return String(n) === lexeme ? n : new RawNumber(lexeme);
}

export const isNumber = (v) => typeof v === 'number' || v instanceof RawNumber;
export const lexeme = (v) => (typeof v === 'number' ? String(v) : v.raw);

export class Parser {
  constructor(text, { refs = false } = {}) {
    this.text = text;
    this.pos = 0;
    this.refs = refs;
    this.previousKeys = [];
  }

  fail(message, pos = this.pos) { throw new JsonError(message, this.text, pos); }

  skipSpace() {
    const { text } = this;
    let c = text.charCodeAt(this.pos);
    while (c === 32 || c === 10 || c === 13 || c === 9) c = text.charCodeAt(++this.pos);
    return c;
  }

  value(depth = 0) {
    if (depth > MAX_DEPTH) this.fail(`Nested deeper than ${MAX_DEPTH} levels`);
    const c = this.skipSpace();
    switch (c) {
      case 0x22: return this.string();
      case 0x7b: return this.object(depth);
      case 0x5b: return this.array(depth);
      case 0x74: return this.word('true', true);
      case 0x66: return this.word('false', false);
      case 0x6e: return this.word('null', null);
      default:
    }
    if (c === 0x2d || (c >= 0x30 && c <= 0x39)) return this.number();
    if (c === 0x23 && this.refs) return this.ref();
    return this.unexpected();
  }

  unexpected() {
    if (this.pos >= this.text.length) this.fail('Unexpected end of JSON');
    return this.fail(`Unexpected ${JSON.stringify(String.fromCodePoint(this.text.codePointAt(this.pos)))}`);
  }

  word(word, value) {
    if (!this.text.startsWith(word, this.pos)) this.unexpected();
    this.pos += word.length;
    return value;
  }

  number() {
    NUMBER.lastIndex = this.pos;
    const match = NUMBER.exec(this.text);
    if (!match) this.fail('Bad number');
    this.pos = NUMBER.lastIndex;
    return toNumber(match[0]);
  }

  ref() {
    const match = /^#(\d+)/.exec(this.text.slice(this.pos, this.pos + 12));
    if (!match) this.unexpected();
    this.pos += match[0].length;
    return new TableRef(Number(match[1]));
  }

  string() {
    const { text } = this;
    const start = this.pos;
    let escaped = false;
    let i = start + 1;
    for (;; i++) {
      const c = text.charCodeAt(i);
      if (c === 0x22) break;
      if (c === 0x5c) { escaped = true; i++; } else if (c < 0x20) this.fail('Unescaped control character in string', i);
      else if (Number.isNaN(c)) this.fail('Unterminated string', start);
    }
    this.pos = i + 1;
    if (!escaped) return text.slice(start + 1, i);
    try { return JSON.parse(text.slice(start, i + 1)); } catch { return this.fail('Bad escape in string', start); }
  }

  array(depth) {
    const items = [];
    this.pos++;
    if (this.skipSpace() === 0x5d) { this.pos++; return items; }
    for (;;) {
      items.push(this.value(depth + 1));
      const c = this.skipSpace();
      this.pos++;
      if (c === 0x5d) return items;
      if (c !== 0x2c) { this.pos--; this.unexpected(); }
    }
  }

  object(depth) {
    const keys = [];
    const values = [];
    this.pos++;
    if (this.skipSpace() === 0x7d) { this.pos++; return new Obj(keys, values); }
    for (;;) {
      if (this.skipSpace() !== 0x22) this.unexpected();
      keys.push(this.string());
      if (this.skipSpace() !== 0x3a) this.unexpected();
      this.pos++;
      values.push(this.value(depth + 1));
      const c = this.skipSpace();
      this.pos++;
      if (c === 0x7d) break;
      if (c !== 0x2c) { this.pos--; this.unexpected(); }
    }
    return new Obj(this.shareKeys(keys, depth), values);
  }

  // Records in an array nearly always have the same keys; sharing them saves most of the memory.
  shareKeys(keys, depth) {
    const previous = this.previousKeys[depth];
    if (previous?.length === keys.length && keys.every((k, i) => k === previous[i])) return previous;
    this.previousKeys[depth] = keys;
    return keys;
  }
}

/**
 * Parse one JSON document, or a JSON Lines sequence.
 * @param {string} text
 * @param {{ lines?: boolean }} [options] lines: true = always a sequence, false = never, undefined = detect
 * @returns {{ root: any, lines: boolean }} for a sequence, root is an array of its values
 */
export function parse(text, { lines } = {}) {
  const parser = new Parser(text);
  const items = [];
  parser.skipSpace();
  if (lines && parser.pos >= text.length) return { root: items, lines: true };
  for (;;) {
    items.push(parser.value());
    const end = parser.pos;
    parser.skipSpace();
    if (parser.pos >= text.length) break;
    if (lines === false || !text.slice(end, parser.pos).includes('\n')) parser.unexpected();
  }
  const isLines = lines ?? items.length > 1;
  return { root: isLines ? items : items[0], lines: isLines };
}

/** Minified JSON (or indented with `indent` spaces). Numbers are written exactly as they were read. */
export function stringify(value, indent = 0, level = 0) {
  if (typeof value === 'string') return JSON.stringify(value);
  if (value === null || typeof value !== 'object') return String(value);
  if (value instanceof RawNumber) return value.raw;
  if (value instanceof TableRef) return `#${value.id}`;
  const colon = indent ? ': ' : ':';
  const isArray = Array.isArray(value);
  const parts = isArray
    ? value.map((v) => stringify(v, indent, level + 1))
    : value.keys.map((k, i) => JSON.stringify(k) + colon + stringify(value.values[i], indent, level + 1));
  const [open, close] = isArray ? '[]' : '{}';
  if (!parts.length) return open + close;
  if (!indent) return open + parts.join(',') + close;
  const pad = '\n' + ' '.repeat(indent * (level + 1));
  return open + pad + parts.join(',' + pad) + '\n' + ' '.repeat(indent * level) + close;
}

export function stringifyDocument(root, lines, indent = 0) {
  return lines ? root.map((item) => stringify(item)).join('\n') : stringify(root, indent);
}

/** Follow a path: `data.items.0`, or a JSON Pointer (`/data/items/0`) when keys contain dots. */
export function select(root, path) {
  if (path === '' || path === '.') return root;
  const steps = path.startsWith('/')
    ? path.slice(1).split('/').map((s) => s.replaceAll('~1', '/').replaceAll('~0', '~'))
    : path.split('.');
  let value = root;
  for (const step of steps) {
    let next;
    if (Array.isArray(value)) next = /^\d+$/.test(step) ? value[Number(step)] : undefined;
    else if (value instanceof Obj) next = value.values[value.keys.lastIndexOf(step)];
    if (next === undefined) throw new PathError(`Path "${path}" not found: no "${step}" there`);
    value = next;
  }
  return value;
}
