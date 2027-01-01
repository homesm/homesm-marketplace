// The folder the build writes into: the build empties its folder, so it
// takes none where something else would be lost.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { repoRoot } from '../lib/contracts.mjs';
import { outputProblem } from '../lib/output.mjs';
import { folder as temp } from './market.mjs';

/** A folder that stands for the repository, with a folder beside it for the build. */
function place() {
  const base = temp('case');
  const root = join(base, 'work', 'repository');
  mkdirSync(join(root, 'items'), { recursive: true });
  return { base, root };
}

const folder = (path, files = {}) => {
  mkdirSync(path, { recursive: true });
  for (const [name, text] of Object.entries(files)) {
    mkdirSync(dirname(join(path, name)), { recursive: true });
    writeFileSync(join(path, name), text);
  }
  return path;
};

const CATALOGUE = JSON.stringify({ kind: 'catalogue', issued: 1, items: [], withdrawn: [] });
const site = (path) => folder(path, { 'catalogue.json': CATALOGUE, 'record.json': '{}', 'items/acme.plug/1.0.0/acme.plug-1.0.0.tar': 'x' });

test('the build takes a new folder, an empty one, and one an earlier build left', () => {
  const { base, root } = place();
  assert.equal(outputProblem(join(root, 'out', 'site'), root), null);
  assert.equal(outputProblem(folder(join(base, 'empty')), root), null);
  assert.equal(outputProblem(site(join(base, 'site')), root), null);
});

test('the build stops at a folder that holds anything else', () => {
  const { base, root } = place();
  const made = /holds files that no build of the published folder made/;
  assert.match(outputProblem(folder(join(base, 'kept'), { 'keep/file.txt': 'x' }), root), made);
  assert.match(outputProblem(folder(join(base, 'other'), { 'catalogue.json': '{"name": "something else"}' }), root), made);
  assert.match(outputProblem(folder(join(base, 'broken'), { 'catalogue.json': '{' }), root), made);
  // A folder of the repository itself, such as items/.
  assert.match(outputProblem(folder(join(root, 'items'), { 'acme.plug/plug.device.yaml': 'x' }), root), made);
  const file = join(folder(join(base, 'files')), 'site');
  writeFileSync(file, 'x');
  assert.match(outputProblem(file, root), /is not a folder/);
});

test('the build never writes into the repository, or a folder it lies in', () => {
  const { base, root } = place();
  for (const out of [root, join(root, '..'), base]) assert.match(outputProblem(out, root), /is this repository, or a folder it lies in/);
});

test('the command stops before it touches a folder it may not empty', () => {
  const kept = folder(join(temp('kept'), 'mine'), { 'notes.txt': 'keep me' });
  const done = spawnSync(process.execPath, [join(repoRoot, 'tools', 'build-site.mjs'), '--issued', '1790000000', '--first', '--out', kept], { encoding: 'utf8' });
  assert.equal(done.status, 2, done.stderr);
  assert.match(done.stderr, /The published folder was not built: .* holds files that no build of the published folder made/);
  assert.equal(readFileSync(join(kept, 'notes.txt'), 'utf8'), 'keep me');
  assert.ok(existsSync(kept));
  // The command is told where the record is, or that there is none yet: never neither, never both.
  for (const args of [[], ['--first', '--published', kept]]) {
    const neither = spawnSync(process.execPath, [join(repoRoot, 'tools', 'build-site.mjs'), '--issued', '1790000000', ...args, '--out', join(temp('new'), 'site')], { encoding: 'utf8' });
    assert.equal(neither.status, 2, neither.stderr);
    assert.match(neither.stderr, /one of --published <folder> and --first is needed/);
  }
});
