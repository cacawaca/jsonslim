#!/usr/bin/env node
import { readFileSync, statSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { basename, extname } from 'node:path';
import { JsonError, decode, describe, estimateTokens, fromTable, overview, parse, sample, select, shape, stringify, toPlain, toTable } from '../src/index.js';

const USAGE = `jsonslim - make a large JSON fit into a prompt

Usage:
  jsonslim [file]                    shape plus a few real items (reads stdin without a file, or with -)
  jsonslim shape [file]              types, optional keys, ranges, enums, array lengths
  jsonslim sample [file]             valid JSON with a few real items per array and long strings cut
  jsonslim table [file]              arrays of objects as compact tables, lossless
  jsonslim table --restore [file]    a table back to the same JSON

Options:
  -n, --items <n>      items to keep per array (default 3, without a mode 2)
  --max-string <n>     cut longer strings in samples (default 200, without a mode 120)
  --max-keys <n>       list at most n keys per object in a shape (default 40)
  --path <path>        use only this part: data.items.0 or /data/items/0
  --jsonl              treat the input as JSON Lines (detected automatically in most cases)
  --pretty             indent the output of sample and table --restore
  --json               shape: machine-readable output
  -q, --quiet          no size summary on stderr
  -v, --version, -h, --help

Token counts are estimates: UTF-8 bytes / 4.

Exit codes: 0 ok, 1 the input is not valid JSON (or not a valid table), 2 bad usage or unreadable file.
`;

const MODES = ['shape', 'sample', 'table'];
// Just below the longest string V8 can hold.
const MAX_BYTES = 510 * 1024 * 1024;

class UsageError extends Error {}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      items: { type: 'string', short: 'n' }, 'max-string': { type: 'string' }, 'max-keys': { type: 'string', default: '40' },
      path: { type: 'string' }, jsonl: { type: 'boolean' }, pretty: { type: 'boolean' }, json: { type: 'boolean' },
      restore: { type: 'boolean' }, quiet: { type: 'boolean', short: 'q' },
      help: { type: 'boolean', short: 'h' }, version: { type: 'boolean', short: 'v' },
    },
  });
  if (values.version) {
    console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version);
    return 0;
  }
  if (values.help) { process.stdout.write(USAGE); return 0; }

  const mode = MODES.includes(positionals[0]) ? positionals.shift() : 'overview';
  if (positionals.length > 1) throw new UsageError('Give one file at a time.');
  if (values.restore && mode !== 'table') throw new UsageError('--restore belongs to table: jsonslim table --restore <file>');
  if (values.json && mode !== 'shape') throw new UsageError('--json belongs to shape; sample already prints JSON.');
  const options = {
    items: number(values, 'items', mode === 'overview' ? 2 : 3),
    maxString: number(values, 'max-string', mode === 'overview' ? 120 : 200),
    maxKeys: number(values, 'max-keys', 40),
  };
  const file = positionals[0] ?? '-';
  if (file === '-' && process.stdin.isTTY) throw new UsageError('No file given and nothing on stdin.');
  const input = decode(await read(file));
  if (!input.valid) {
    if (mode === 'table') { console.error(`${name(file)}: not valid ${input.encoding.toUpperCase()}, so a lossless table is impossible.`); return 1; }
    console.error(`Warning: ${name(file)} is not valid ${input.encoding.toUpperCase()}; broken characters are shown as U+FFFD.`);
  }
  if (values.restore) {
    print(fromTable(input.text, { indent: values.pretty ? 2 : 0 }));
    return 0;
  }

  const parsed = parse(input.text, { lines: values.jsonl || ['.jsonl', '.ndjson'].includes(extname(file).toLowerCase()) || undefined });
  const root = values.path === undefined ? parsed.root : select(parsed.root, values.path);
  const lines = parsed.lines && root === parsed.root;
  const output = render(mode, root, lines, options, values);
  print(output);
  if (!values.quiet) console.error(`${name(file)}: ~${count(estimateTokens(input.text))} tokens -> ~${count(estimateTokens(output))} (estimate: bytes / 4)`);
  return 0;
}

function render(mode, root, lines, options, values) {
  if (mode === 'overview') return overview(root, options);
  if (mode === 'shape') return values.json ? JSON.stringify(toPlain(shape(root)), null, 2) : describe(shape(root), options);
  if (mode === 'sample') {
    const { value, cuts } = sample(root, options);
    if (!values.quiet) {
      const byPath = new Map();
      for (const { path, kept, total } of cuts) if (!byPath.has(path)) byPath.set(path, `${kept} of ${count(total)}`);
      for (const [path, text] of byPath) console.error(`${path}: ${text} items kept`);
    }
    return stringify(value, values.pretty ? 2 : 0);
  }
  const { text, tables } = toTable({ root, lines });
  if (!tables.length && !values.quiet) console.error('No array of objects became smaller as a table; the JSON is only minified.');
  return text;
}

function number(values, option, fallback) {
  if (values[option] === undefined) return fallback;
  if (!/^\d+$/.test(values[option])) throw new UsageError(`--${option} must be a whole number.`);
  return Number(values[option]);
}

const count = (n) => n.toLocaleString('en-US');
const name = (file) => (file === '-' ? 'stdin' : basename(file));
const print = (text) => process.stdout.write(text.endsWith('\n') ? text : `${text}\n`);

async function read(file) {
  const tooLarge = () => new UsageError(`${name(file)} is larger than ${MAX_BYTES / 1024 / 1024} MB, which is more than jsonslim can hold.`);
  if (file !== '-') {
    if (statSync(file).size > MAX_BYTES) throw tooLarge();
    return readFileSync(file);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of process.stdin) {
    chunks.push(chunk);
    size += chunk.length;
    if (size > MAX_BYTES) throw tooLarge();
  }
  return Buffer.concat(chunks);
}

function explain(error) {
  if (error.code?.startsWith('ERR_PARSE_ARGS') || error instanceof UsageError) return [2, `${error.message}\n\n${USAGE}`];
  if (error.name === 'PathError') return [2, error.message];
  if (error.syscall) return [2, `Cannot read ${error.path ?? 'stdin'}: ${error.code === 'ENOENT' ? 'no such file' : error.code}`];
  return [1, error instanceof JsonError ? `Not valid JSON: ${error.message}` : error.message];
}

// `jsonslim big.json | head` closes the pipe early; that is not an error.
process.stdout.on('error', (error) => { if (error.code === 'EPIPE') process.exit(0); throw error; });

try {
  process.exitCode = await main();
} catch (error) {
  const [code, message] = explain(error);
  console.error(message);
  process.exitCode = code;
}
