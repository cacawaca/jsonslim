import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const BIN = fileURLToPath(new URL('../bin/jsonslim.js', import.meta.url));
const dir = mkdtempSync(join(tmpdir(), 'jsonslim-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const run = (args, input = '') => spawnSync(process.execPath, [BIN, ...args], { input, encoding: 'utf8' });
const file = (name, content) => { const path = join(dir, name); writeFileSync(path, content); return path; };
const users = JSON.stringify(Array.from({ length: 20 }, (_, i) => ({ id: i, name: `Имя ${i}` })));

test('exit codes', () => {
  assert.equal(run(['--help']).status, 0);
  assert.match(run(['--version']).stdout, /^\d+\.\d+\.\d+\n$/);
  assert.equal(run(['--nope']).status, 2);
  assert.equal(run(['-n', 'many'], '[]').status, 2);
  assert.equal(run(['--json'], '[]').status, 2);
  assert.equal(run(['--path', 'x'], '{}').status, 2);
  const missing = run([join(dir, 'missing.json')]);
  assert.equal(missing.status, 2);
  assert.match(missing.stderr, /^Cannot read .*missing\.json: no such file\n$/);
  const broken = run(['shape'], '{"a":');
  assert.equal(broken.status, 1);
  assert.equal(broken.stderr, 'Not valid JSON: Unexpected end of JSON at line 1, column 6\n');
  assert.equal(broken.stdout, '');
});

test('table and --restore through files', () => {
  const table = run(['table', file('данные.json', users)]);
  assert.equal(table.status, 0, table.stderr);
  assert.ok(table.stdout.length < users.length);
  const back = run(['table', '--restore', file('t.txt', table.stdout)]);
  assert.equal(back.stdout, `${users}\n`);
});

test('BOM and the UTF-16 that PowerShell writes', () => {
  for (const content of [`\ufeff${users}`, Buffer.from(`\ufeff${users}`, 'utf16le'), Buffer.from(`\ufeff${users}`, 'utf16le').swap16()]) {
    const out = run(['shape', file('bom.json', content)]);
    assert.equal(out.status, 0, out.stderr);
    assert.match(out.stdout, /name: string, 5\.\.6 chars, e\.g\. "Имя 0"/);
  }
});

test('invalid UTF-8: shape warns, table refuses', () => {
  const path = file('bad.json', Buffer.from([0x5b, 0x22, 0xff, 0x22, 0x5d]));
  assert.match(run(['shape', path]).stderr, /not valid UTF-8/);
  assert.equal(run(['shape', path]).status, 0);
  assert.equal(run(['table', path]).status, 1);
});

test('stdin split in the middle of characters', async () => {
  const child = spawn(process.execPath, [BIN, 'sample', '-n', '100', '-q']);
  let out = '';
  child.stdout.setEncoding('utf8').on('data', (d) => { out += d; });
  const bytes = Buffer.from(users);
  for (let i = 0; i < bytes.length; i += 7) {
    child.stdin.write(bytes.subarray(i, i + 7));
    if (i < 70) await new Promise((resolve) => { setTimeout(resolve, 5); });
  }
  child.stdin.end();
  assert.equal(await new Promise((resolve) => { child.on('close', resolve); }), 0);
  assert.equal(out, `${users}\n`);
});

test('.jsonl is a sequence even with one line; --path narrows', () => {
  assert.match(run(['shape', file('one.jsonl', '{"a":1}\n')]).stdout, /^array of 1 \{/);
  assert.equal(run(['sample', '--path', 'a.1', '-q'], '{"a":[1,{"b":2.0}]}').stdout, '{"b":2.0}\n');
});

test('shape --json is parseable and sample keeps stdout pure', () => {
  assert.equal(JSON.parse(run(['shape', '--json'], users).stdout).array.maxLength, 20);
  const out = run(['sample', '-n', '2'], users);
  assert.equal(JSON.parse(out.stdout).length, 2);
  assert.match(out.stderr, /\(root\): 2 of 20 items kept/);
});
