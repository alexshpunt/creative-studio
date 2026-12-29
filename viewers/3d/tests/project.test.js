// The tools work with a project that has no install of its own.
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { test } from 'node:test';

const CHECK = resolve(import.meta.dirname, '../tools/check.mjs'), PROJECT = join(import.meta.dirname, 'project');

test('a scene imports the engine by name, also when the tool starts in a folder of the project', () => {
  for (const cwd of [PROJECT, join(PROJECT, 'scenes')]) assert.match(execFileSync('node', [CHECK, 'stool'], { cwd, encoding: 'utf8' }), /stool\/seat .*PASSED/s);
});

test('outside a project a tool stops and does not take the files of the engine', (t) => {
  const cwd = mkdtempSync(join(tmpdir(), 'no-project-'));
  t.after(() => rmSync(cwd, { recursive: true }));
  assert.notEqual(spawnSync('node', [CHECK, 'stool'], { cwd }).status, 0);
});
