import { Obj, Parser, RawNumber, TableRef, stringify, stringifyDocument, parse, toNumber } from './parse.js';

const MAGIC = 'jsonslim table v1';
const LEGEND = 'cells split by |; empty = key absent; unquoted text = string; a line starting with = is one raw JSON item';
const MAX_COLUMNS = 200;
const JSON_NUMBER = /^-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
// Wider than JSON's grammar, so that "007" or "+1.5" is also quoted: a reader would take it for a number.
const LOOKS_LIKE_OTHER = /^(?:[-+]?\.?\d+\.?\d*(?:[eE][+-]?\d+)?|true|false|null)$/i;
const NEEDS_QUOTES = /^["[{=]|[|\u0000-\u001f\u007f-\u009f\u2028\u2029]/;

/**
 * JSON or JSON Lines text -> table text. Every array of objects that gets smaller as a table becomes one.
 * @returns {{ text: string, tables: { path: string, rows: number, columns: number }[], lines: boolean }}
 */
export function toTable(source, options = {}) {
  const { root, lines } = typeof source === 'string' ? parse(source, options) : source;
  const tables = [];
  const skeleton = extract(root, '', tables);
  const head = `${MAGIC}${lines ? ' jsonl' : ''} (${LEGEND})\n${stringify(skeleton)}\n`;
  const text = head + tables.map((t, i) => `#${i + 1} rows=${t.rows}\n${t.text}`).join('');
  return { text, tables: tables.map(({ path, rows, columns }) => ({ path, rows, columns })), lines };
}

// Outermost arrays win: a table inside a table cell stays JSON.
function extract(value, path, tables) {
  if (Array.isArray(value)) {
    const table = encodeTable(value);
    if (table) {
      tables.push({ path: path || '(root)', ...table });
      return new TableRef(tables.length);
    }
    return value.map((v, i) => extract(v, `${path}[${i}]`, tables));
  }
  if (value instanceof Obj) return new Obj(value.keys, value.values.map((v, i) => extract(v, path ? `${path}.${value.keys[i]}` : value.keys[i], tables)));
  return value;
}

function encodeTable(items) {
  if (items.length < 2) return null;
  const columns = mergeColumns(items);
  if (!columns) return null;
  const index = new Map(columns.map((c, i) => [c, i]));
  const text = new TextBuilder();
  text.line(columns.map(encodeString).join('|'));
  let jsonLength = 1;
  for (const item of items) {
    text.line(encodeRow(item, index));
    jsonLength += stringify(item).length + 1;
  }
  if (text.length >= jsonLength) return null;
  const table = { rows: items.length, columns: columns.length, text: text.toString() };
  verify(table.text, items);
  return table;
}

// Millions of short rows are joined in blocks: one array with all of them would cost several times the text.
class TextBuilder {
  length = 0;
  #blocks = [];
  #lines = [];
  line(text) {
    this.length += text.length + 1;
    if (this.#lines.push(text) === 10000) this.#flush();
  }
  #flush() { this.#blocks.push(`${this.#lines.join('\n')}\n`); this.#lines = []; }
  toString() { if (this.#lines.length) this.#flush(); return this.#blocks.join(''); }
}

// "Lossless" is the promise of this format, so every table is read back and compared before it is returned.
function verify(text, items) {
  let i = 0;
  for (const row of decodeRows(new Parser(text), items.length)) {
    if (!same(row, items[i++])) throw new Error('Internal error: the table does not restore to the same JSON. Please report this.');
  }
}

function same(a, b) {
  if (Object.is(a, b)) return true;
  if (a === null || b === null || typeof a !== 'object' || a.constructor !== b.constructor) return false;
  if (a instanceof RawNumber) return a.raw === b.raw;
  if (Array.isArray(a)) return a.length === b.length && a.every((v, i) => same(v, b[i]));
  return a.keys.length === b.keys.length && a.keys.every((k, i) => k === b.keys[i] && same(a.values[i], b.values[i]));
}

// One column order that as many rows as possible agree with: an unknown key goes right after the key before it.
function mergeColumns(items) {
  const columns = [];
  const known = new Set();
  let last;
  for (const item of items) {
    if (!(item instanceof Obj) || item.keys === last) continue;
    last = item.keys;
    let at = 0;
    for (const key of last) {
      if (known.has(key)) { at = columns.indexOf(key) + 1; continue; }
      columns.splice(at++, 0, key);
      known.add(key);
      if (columns.length > MAX_COLUMNS) return null;
    }
  }
  return columns.length ? columns : null;
}

function encodeRow(item, index) {
  if (!(item instanceof Obj) || !item.keys.length) return `=${stringify(item)}`;
  const cells = new Array(index.size).fill('');
  let previous = -1;
  for (let i = 0; i < item.keys.length; i++) {
    const at = index.get(item.keys[i]);
    // Different key order, or a duplicate key: a table row cannot say that, raw JSON can.
    if (at <= previous) return `=${stringify(item)}`;
    cells[previous = at] = encodeCell(item.values[i]);
  }
  return cells.join('|');
}

const encodeCell = (value) => (typeof value === 'string' ? encodeString(value) : stringify(value));

function encodeString(s) {
  const bare = s !== '' && !NEEDS_QUOTES.test(s) && s.trim() === s && !LOOKS_LIKE_OTHER.test(s) && s.isWellFormed();
  return bare ? s : JSON.stringify(s);
}

/** Table text -> the JSON it was made from (minified; JSON Lines stays JSON Lines). */
export function fromTable(text, { indent = 0 } = {}) {
  const { root, lines } = parseTable(text);
  return stringifyDocument(root, lines, indent);
}

export function parseTable(text) {
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  const parser = new Parser(text, { refs: true });
  const head = restOfLine(parser);
  if (!head.startsWith(MAGIC)) throw new Error(`Not a jsonslim table: the first line must start with "${MAGIC}"`);
  const skeleton = parser.value();
  endOfLine(parser);
  const tables = [];
  while (parser.pos < text.length) {
    const header = restOfLine(parser);
    if (!header && parser.pos >= text.length) break;
    const match = /^#(\d+) rows=(\d+)$/.exec(header);
    if (!match || Number(match[1]) !== tables.length + 1) parser.fail(`Expected "#${tables.length + 1} rows=..."; rows were probably added or lost before this point`);
    tables.push([...decodeRows(parser, Number(match[2]))]);
  }
  const used = new Set();
  const root = fill(skeleton, tables, used);
  if (used.size !== tables.length) throw new Error('A table is not referenced from the document line');
  return { root, lines: head.startsWith(`${MAGIC} jsonl`) };
}

function fill(value, tables, used) {
  if (value instanceof TableRef) {
    const table = tables[value.id - 1];
    if (!table) throw new Error(`Table #${value.id} is missing`);
    used.add(value.id);
    return table;
  }
  if (Array.isArray(value)) return value.map((v) => fill(v, tables, used));
  if (value instanceof Obj) return new Obj(value.keys, value.values.map((v) => fill(v, tables, used)));
  return value;
}

function* decodeRows(parser, rows) {
  const columns = readCells(parser, true);
  for (let n = 0; n < rows; n++) {
    if (parser.pos >= parser.text.length) parser.fail(`Expected ${rows} rows, found ${n}`);
    if (parser.text[parser.pos] === '=') {
      parser.pos++;
      const item = parser.value();
      endOfLine(parser);
      yield item;
      continue;
    }
    const start = parser.pos;
    const cells = readCells(parser, false);
    if (cells.length !== columns.length) parser.fail(`Expected ${columns.length} cells, found ${cells.length}`, start);
    if (!cells.includes(undefined)) { yield new Obj(columns, cells); continue; }
    const present = cells.map((c, i) => i).filter((i) => cells[i] !== undefined);
    yield new Obj(present.map((i) => columns[i]), present.map((i) => cells[i]));
  }
}

function readCells(parser, asKeys) {
  const { text } = parser;
  const cells = [];
  for (;;) {
    const c = text[parser.pos];
    if (c === '"' || (!asKeys && (c === '[' || c === '{'))) cells.push(parser.value());
    else {
      const start = parser.pos;
      while (parser.pos < text.length && text[parser.pos] !== '|' && text[parser.pos] !== '\n') parser.pos++;
      const bare = text.slice(start, parser.pos).replace(/\r$/, '');
      cells.push(asKeys ? bare : decodeBare(bare));
    }
    if (text[parser.pos] !== '|') { endOfLine(parser); return cells; }
    parser.pos++;
  }
}

function decodeBare(s) {
  if (s === '') return undefined;
  if (s === 'null') return null;
  if (s === 'true' || s === 'false') return s === 'true';
  return JSON_NUMBER.test(s) ? toNumber(s) : s;
}

function restOfLine(parser) {
  const end = parser.text.indexOf('\n', parser.pos);
  const line = parser.text.slice(parser.pos, end < 0 ? undefined : end);
  parser.pos = end < 0 ? parser.text.length : end + 1;
  return line.replace(/\r$/, '');
}

function endOfLine(parser) {
  if (parser.text[parser.pos] === '\r') parser.pos++;
  if (parser.pos >= parser.text.length) return;
  if (parser.text[parser.pos] !== '\n') parser.unexpected();
  parser.pos++;
}
