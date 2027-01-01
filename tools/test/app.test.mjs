// An app's release, checked as data (lib/app.mjs), and asking
// GitHub (lib/github.mjs).

import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { appFileProblems, appManifestProblems, checkRelease, compareVersions, readRelease, repositoryOf } from '../lib/app.mjs';
import { itemArchive, makeArchive, manifestBytes } from '../lib/archive.mjs';
import { Unreachable, github } from '../lib/github.mjs';
import { appManifest, programs, release } from '../local/app.mjs';
import { contracts } from './market.mjs';

const NAME = 'octo-cat/desk-plug';
const manifest = (more) => appManifest({ id: 'octo-cat.desk_plug', repository: NAME, name: 'Desk plug', more });
const program = programs();
const inOrder = (files) => Object.entries(files).map(([name, data]) => ({ name, data }));
const made = (doc = manifest(), files = program) => {
  const { files: two } = release(doc, files);
  return { doc: JSON.parse(two['homesm-app.json']), tar: two['homesm-app.tar'], json: two['homesm-app.json'] };
};
/** A client that answers with these files, as `lib/github.mjs` would. */
const client = (files) => ({
  download: async (path, most) => {
    const bytes = files[path.split('/').at(-1)];
    return bytes === undefined ? { status: 404, bytes: null } : { status: 200, bytes: bytes.length > most ? null : bytes };
  },
});
const problemsOf = async ({ json, tar }) => {
  const at = client({ 'homesm-app.json': json, 'homesm-app.tar': tar });
  const read = await readRelease(at, NAME, { contracts });
  return read.problems.length ? read.problems.join('\n') : (await checkRelease(at, NAME, read.doc, { contracts, owner: 'octo-cat' })).problems.join('\n');
};

test('the address of a repository, as people type one', () => {
  for (const typed of ['https://github.com/Octo-Cat/desk.plug', 'http://www.github.com/Octo-Cat/desk.plug/', 'github.com/Octo-Cat/desk.plug.git', ' Octo-Cat/desk.plug ']) assert.deepEqual(repositoryOf(typed), { owner: 'Octo-Cat', name: 'desk.plug' }, typed);
  for (const typed of ['', 'desk-plug', 'https://github.com/octo-cat', 'https://github.com/octo-cat/desk-plug/releases', 'https://github.com.evil.example/a/b', 'https://example.net/a/b', 'https://github.com/a/b?x=1', 'https://github.com/a/b#x', 'https://github.com/../b', 'a/..', '-a/b', 'a b/c', 'https://me@github.com/a/b', 'a/b\nc/d']) assert.equal(repositoryOf(typed), null, typed);
});

test('versions in the order of semantic versioning', () => {
  const order = ['1.0.0-alpha', '1.0.0-alpha.1', '1.0.0-alpha.beta', '1.0.0-beta', '1.0.0-beta.2', '1.0.0-beta.11', '1.0.0-rc.1', '1.0.0', '1.0.9', '1.0.10', '2.0.0'];
  for (const [i, a] of order.entries()) for (const [j, b] of order.entries()) assert.equal(Math.sign(compareVersions(a, b)), Math.sign(i - j), `${a} ${b}`);
});

test('a release that is as the contract says passes, and says what the list keeps', async () => {
  const { doc, tar, json } = made();
  const checked = await checkRelease(client({ 'homesm-app.tar': tar }), NAME, doc, { contracts, owner: 'octo-cat' });
  assert.deepEqual(checked.problems, []);
  assert.deepEqual(checked.version, { version: '0.1.0', ...doc.file, manifest: doc.manifest });
  assert.equal(await problemsOf({ json, tar }), '');
  // An archive another tool made: folders and a leading "./" are passed over, as a home does.
  assert.deepEqual(appFileProblems(makeArchive([{ name: 'manifest.json', data: manifestBytes(doc.manifest) }, ...inOrder(program)]), doc.manifest), []);
});

test('what a release is refused for', async () => {
  const { json, tar, doc } = made();
  const refusal = async (what, why) => assert.match(await problemsOf({ json, tar, ...what }), why);
  const asked = async (more, why) => refusal(made(manifest(more)), why);
  const module = manifest().module;
  // No release, no file, and files that are none.
  await refusal({ json: undefined }, /\[no_release\] the repository has no release with the file homesm-app.json/);
  await refusal({ tar: undefined }, /\[no_file\] the release v0.1.0 has no file homesm-app.tar/);
  await refusal({ json: Buffer.from('<html>') }, /homesm-app.json is not JSON/);
  await refusal({ json: Buffer.from('{"format": 1}') }, /homesm-app.json is not correct/);
  await refusal({ json: Buffer.alloc(128 * 1024 + 1) }, /\[too_large\] homesm-app.json/);
  await refusal({ tar: Buffer.alloc(16 * 1024 * 1024 + 1) }, /\[too_large\] homesm-app.tar/);
  await refusal({ tar: Buffer.concat([tar, Buffer.alloc(512)]) }, /homesm-app.tar is not the file homesm-app.json names/);
  // The manifest: whose it is, and what it is.
  await asked({ id: 'someone-else.desk_plug', publisher: { ...manifest().publisher, id: 'someone-else' } }, /\[id_owner\] the app's id is someone-else.desk_plug; its first half is the repository's owner: octo-cat.desk_plug/);
  await asked({ publisher: { ...manifest().publisher, id: 'homesm' } }, /the manifest's publisher is homesm; it is the first half of the id/);
  await asked({ name: 'Official plug' }, /holds "Official"/);
  await asked({ name: 'Desk plug \ud800' }, /\[release\] homesm-app.json is not correct: \/manifest\/name holds half of a character/);
  await asked({ replaces: 'octo-cat.old_plug' }, /\[replaces\]/);
  await asked({ module: { ...module, memory_mib: 513 } }, /homesm-app.json is not correct|the manifest is not correct/);
  await asked({ module: { ...module, offers: ['onoff', 'power'] } }, /offers "power", which is no capability HomeSM knows/);
  await asked({ module: { ...module, protocol: [2] } }, /\[protocol\] the manifest's protocol does not name version 1/);
  // Its programs: one for a machine, named after it, and each a program for it.
  const listed = (files) => appManifestProblems({ ...doc.manifest, files }, { contracts, owner: 'octo-cat' }).join('\n');
  const [riscv, x86] = doc.manifest.files;
  assert.equal(listed([riscv]), '');
  assert.match(listed([{ path: riscv.path, sha256: riscv.sha256 }]), /\[program\] the manifest lists no file with a "target"/);
  assert.match(listed([{ ...riscv, target: x86.target }]), /bin\/desk-plug.riscv64 is for x86_64-linux-musl; that file is named bin\/desk-plug.x86_64/);
  assert.match(listed([riscv, riscv]), /two programs for one machine/);
  for (const wrong of [Buffer.from('#!/bin/sh\necho hello\n'), Buffer.alloc(0), program['bin/desk-plug.x86_64']]) {
    await refusal(made(manifest(), { ...program, 'bin/desk-plug.riscv64': wrong }), /\[program\] bin\/desk-plug.riscv64 is not a program for riscv64-linux-musl/);
  }
  assert.deepEqual(appManifestProblems({ ...doc.manifest, item: 'recipe' }, { contracts, owner: 'octo-cat' }).length > 0, true);
  // An app that is in the Marketplace keeps its id, also after its owner took another name.
  assert.deepEqual(appManifestProblems(doc.manifest, { contracts, owner: 'octo-kitten', id: 'octo-cat.desk_plug' }), []);
  assert.match(appManifestProblems(doc.manifest, { contracts, owner: 'octo-cat', id: 'octo-cat.other' }).join('\n'), /\[id_changed\]/);
  // The archive: its manifest and its files are the ones that were said.
  const inside = (entries) => appFileProblems(makeArchive(entries), doc.manifest).join('\n');
  const [first, second, ...others] = [{ name: 'manifest.json', data: manifestBytes(doc.manifest) }, ...inOrder(program)];
  assert.match(inside([second, ...others]), /holds no manifest.json/);
  assert.match(inside([first, ...others]), /does not hold bin\/desk-plug.riscv64/);
  assert.match(inside([{ ...first, data: manifestBytes({ ...doc.manifest, summary: 'Another.' }) }, second, ...others]), /is not the one in homesm-app.json/);
  assert.match(inside([first, { ...second, data: Buffer.from('x') }, ...others]), /is not the file the manifest names/);
  assert.match(inside([first, second, ...others, { name: 'more.txt', data: Buffer.from('x') }]), /holds "more.txt", which the manifest does not list/);
  assert.match(appFileProblems(Buffer.from('PK'), doc.manifest).join('\n'), /\[file\] homesm-app.tar/);
  assert.ok(itemArchive(doc.manifest, new Map(Object.entries(program))).equals(tar));
});

test('GitHub is asked with limits, and an answer it does not give decides nothing', async () => {
  const seen = [];
  let failing = 0;
  const server = createServer((request, response) => {
    seen.push([request.url, request.headers.authorization]);
    const to = (status, headers = {}, body = '') => response.writeHead(status, headers).end(body);
    if (request.url === '/api/flaky') return failing++ < 2 ? to(502) : to(200, {}, '{"id": 1}');
    if (request.url === '/api/limited') return to(403, {}, '{}');
    if (request.url === '/api/down') return to(500);
    if (request.url === '/api/html') return to(200, {}, '<html>');
    if (request.url === '/file') return to(302, { location: '/stored' });
    if (request.url === '/stored') return to(200, {}, 'x'.repeat(100));
    if (request.url === '/away') return to(302, { location: 'http://127.0.0.1:9/stolen' });
    if (request.url === '/round') return to(302, { location: '/round' });
    return to(404, {}, '{}');
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const at = `http://127.0.0.1:${server.address().port}`;
  const client_ = github({ api: `${at}/api`, web: at, token: 'secret-of-the-job', pause: 1 });
  try {
    assert.deepEqual(await client_.api('/flaky'), { status: 200, doc: { id: 1 } });
    assert.equal((await client_.api('/nothing')).status, 404);
    for (const path of ['/limited', '/down', '/html']) await assert.rejects(client_.api(path), Unreachable, path);
    // A file comes by way of GitHub's own hosts only, never longer than said, and without the token.
    seen.length = 0;
    assert.equal((await client_.download('/file', 100)).bytes.length, 100);
    assert.equal((await client_.download('/file', 99)).bytes, null);
    assert.ok(seen.every(([, token]) => token === undefined));
    assert.deepEqual(await client_.download('/away', 100), { status: 404, bytes: null });
    assert.equal((await client_.download('/round', 100)).status, 404);
  } finally {
    server.close();
  }
  await assert.rejects(github({ api: 'http://127.0.0.1:9', web: at, token: '', pause: 1 }).api('/x'), Unreachable);
});
