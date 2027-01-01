// An item's file: the one way this repository writes the archive, what its
// reader refuses, and that an archive is taken only when it is the one made
// here from the manifest and the files the manifest names.

import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  MANIFEST_NAME,
  archiveName,
  itemArchive,
  itemArchiveProblem,
  itemPathProblem,
  itemPathsProblems,
  makeArchive,
  manifestBytes,
  openItemArchive,
  readArchive,
  sha256,
} from '../lib/archive.mjs';

const BLOCK = 512;
const bytesOf = (text) => Buffer.from(text, 'utf8');

/** A manifest that lists `files`, a map of path to text. */
const manifestOf = (files, more = {}) => ({
  format: 1,
  id: 'acme.plug_one',
  name: 'Acme Plug One',
  version: '1.0.0',
  item: 'device_descriptions',
  publisher: { id: 'acme', name: 'Acme' },
  licence: 'Apache-2.0',
  source: 'https://github.com/acme/homesm-devices',
  homesm: '>=0.1.0',
  files: Object.entries(files).map(([path, text]) => ({ path, sha256: sha256(bytesOf(text)) })),
  ...more,
});
const dataOf = (files) => new Map(Object.entries(files).map(([path, text]) => [path, bytesOf(text)]));

/** Writes a header's checksum again after the test changed the header at `at`. */
function sumAgain(bytes, at) {
  bytes.write('        ', at + 148, 'ascii');
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += bytes[at + i];
  bytes.write(`${sum.toString(8).padStart(6, '0')}\0 `, at + 148, 'ascii');
  return bytes;
}

const FILES = { 'plug-one.device.yaml': 'format: 1\nid: acme.plug_one\n', 'more/plug-two.device.yaml': 'format: 1\nid: acme.plug_two\n' };

test('the name of an item\'s file is <id>-<version>.tar', () => {
  assert.equal(archiveName('acme.plug_one', '1.2.0-rc.1'), 'acme.plug_one-1.2.0-rc.1.tar');
});

test('an archive is written in one way: the same entries give the same bytes', () => {
  const entries = [
    { name: 'manifest.json', data: bytesOf('{}\n') },
    { name: 'a.txt', data: bytesOf('x'.repeat(600)) },
    { name: 'empty', data: Buffer.alloc(0) },
  ];
  const archive = makeArchive(entries);
  assert.ok(archive.equals(makeArchive(entries)));
  // Three headers, 512 + 1024 + 0 bytes of files in whole blocks, two blocks of zeros.
  assert.equal(archive.length, 3 * BLOCK + BLOCK + 2 * BLOCK + 2 * BLOCK);
  assert.ok(archive.subarray(archive.length - 2 * BLOCK).every((byte) => byte === 0));

  // The first header, field by field: nothing of the machine or the day is in it.
  const field = (from, to) => archive.subarray(from, to).toString('latin1');
  assert.equal(field(0, 14), 'manifest.json\0');
  assert.equal(field(100, 108), '0000644\0');
  assert.equal(field(108, 116), '0000000\0');
  assert.equal(field(116, 124), '0000000\0');
  assert.equal(field(124, 136), '00000000003\0');
  assert.equal(field(136, 148), '00000000000\0');
  assert.equal(field(156, 157), '0');
  assert.equal(field(257, 265), 'ustar\x0000');
  assert.ok(archive.subarray(265, 329).every((byte) => byte === 0), 'no owner or group name');
  assert.ok(archive.subarray(345, BLOCK).every((byte) => byte === 0), 'no prefix');

  // The bytes themselves: a change to how a header is written shows here.
  assert.equal(sha256(archive), '72199ce882c992e54bbcb8dd901ecac72b0a5f5549c243e0752f5db0ff807def');

  const read = readArchive(archive);
  assert.equal(read.problem, null);
  assert.deepEqual(read.entries.map((e) => [e.name, e.data.toString('utf8')]), entries.map((e) => [e.name, e.data.toString('utf8')]));
});

test('a long path is divided between the name and the prefix of its header', () => {
  const long = `${'d'.repeat(60)}/${'e'.repeat(60)}/${'f'.repeat(60)}.device.yaml`;
  assert.equal(itemPathProblem(long), null);
  const archive = makeArchive([{ name: long, data: bytesOf('x') }]);
  assert.equal(archive.subarray(0, 100).toString('latin1').replace(/\0+$/, ''), `${'f'.repeat(60)}.device.yaml`);
  assert.equal(archive.subarray(345, 500).toString('latin1').replace(/\0+$/, ''), `${'d'.repeat(60)}/${'e'.repeat(60)}`);
  assert.deepEqual(readArchive(archive).entries.map((e) => e.name), [long]);

  // A last part of more than 100 bytes has no place in a header.
  assert.match(itemPathProblem(`${'g'.repeat(101)}.yaml`), /cannot be written into the archive/);
  assert.match(itemPathProblem(`dir/${'g'.repeat(101)}.yaml`), /cannot be written into the archive/);
  assert.throws(() => makeArchive([{ name: 'g'.repeat(120), data: bytesOf('x') }]), /cannot be written into a tar archive/);
});

test('a path stays inside the item', () => {
  for (const good of ['plug.device.yaml', 'descriptions/plug-one.device.yaml', 'a/b/c.json', '_x/9.yaml']) assert.equal(itemPathProblem(good), null, good);
  assert.match(itemPathProblem(''), /is empty/);
  assert.match(itemPathProblem(undefined), /is empty/);
  assert.match(itemPathProblem('/etc/passwd'), /is not relative/);
  assert.match(itemPathProblem('a//b'), /a part that is empty/);
  assert.match(itemPathProblem('a/./b'), /a part that is empty, "\." or "\.\."/);
  assert.match(itemPathProblem('../b'), /a part that is empty, "\." or "\.\."/);
  assert.match(itemPathProblem('a/../../b'), /a part that is empty, "\." or "\.\."/);
  assert.match(itemPathProblem('a/'), /a part that is empty/);
  assert.match(itemPathProblem('a\\b'), /a backslash, a colon or a control character/);
  assert.match(itemPathProblem('c:b'), /a backslash, a colon or a control character/);
  assert.match(itemPathProblem('a\u0000b'), /a backslash, a colon or a control character/);
  assert.match(itemPathProblem('a\u0085b'), /a backslash, a colon or a control character/);
  assert.match(itemPathProblem('.hidden.yaml'), /does not start with a letter, a digit or an underscore/);
  assert.match(itemPathProblem('a/-rf'), /does not start with a letter, a digit or an underscore/);
  assert.match(itemPathProblem(`${'a/'.repeat(100)}b`), /is longer than 200 bytes/);
  assert.match(itemPathProblem(MANIFEST_NAME), /is the manifest itself/);
  assert.equal(itemPathProblem('more/manifest.json'), null);

  assert.deepEqual(itemPathsProblems(['a.yaml', 'b.yaml']), []);
  assert.deepEqual(itemPathsProblems(['a.yaml', 'a.yaml']), ['a.yaml is listed twice']);
  // Some file systems take these for one name, too.
  assert.deepEqual(itemPathsProblems(['a.yaml', 'A.yaml', 'b/c', 'b./c ']), ['A.yaml is listed twice', 'b./c  is listed twice']);
  for (const name of ['Manifest.JSON', 'manifest.json.', 'manifest.json ']) assert.match(itemPathProblem(name), /is the manifest itself/);
  assert.deepEqual(itemPathsProblems(['a', 'a/b.yaml']), ['a is a file and, in a/b.yaml, a folder']);
});

test('what is not an archive of plain files is refused', () => {
  const good = makeArchive([{ name: 'a.txt', data: bytesOf('hello') }]);
  assert.equal(readArchive(good).problem, null);

  assert.match(readArchive(Buffer.alloc(0)).problem, /length is not a multiple of 512/);
  assert.match(readArchive(good.subarray(0, good.length - 1)).problem, /length is not a multiple of 512/);
  assert.match(readArchive(bytesOf('x'.repeat(BLOCK))).problem, /a header's checksum is wrong/);

  const changed = Buffer.from(good);
  changed[0] = 0x62; // the name, without a new checksum
  assert.match(readArchive(changed).problem, /a header's checksum is wrong/);

  // Whatever is not a plain file: a folder, a link, a header of another form.
  for (const type of ['5', '2', '1', 'x', 'g', 'L', '\0']) {
    const other = Buffer.from(good);
    other.write(type, 156, 'latin1');
    assert.match(readArchive(sumAgain(other, 0)).problem, /an entry that is not a plain file/, JSON.stringify(type));
  }

  // A length that reaches past the end.
  const longer = Buffer.from(good);
  longer.write('00000004000\0', 124, 'ascii');
  assert.match(readArchive(sumAgain(longer, 0)).problem, /ends before its last file does/);
  const unreadable = Buffer.from(good);
  unreadable.write('0000000009x\0', 124, 'ascii');
  assert.match(readArchive(sumAgain(unreadable, 0)).problem, /a length cannot be read/);

  // The end: two blocks of zeros, and nothing after them.
  assert.match(readArchive(good.subarray(0, 2 * BLOCK)).problem, /does not end as one/);
  const after = Buffer.concat([good, Buffer.alloc(BLOCK, 1)]);
  assert.match(readArchive(after).problem, /does not end as one/);
  assert.equal(readArchive(Buffer.concat([good, Buffer.alloc(BLOCK)])).problem, null);

  const name = Buffer.from(good);
  name[1] = 0xff;
  assert.match(readArchive(sumAgain(name, 0)).problem, /a name that is not UTF-8/);
});

test('an item\'s file holds the manifest first, then the files the manifest lists', () => {
  const manifest = manifestOf(FILES);
  const archive = itemArchive(manifest, dataOf(FILES));
  const { entries } = readArchive(archive);
  assert.deepEqual(entries.map((e) => e.name), ['manifest.json', 'plug-one.device.yaml', 'more/plug-two.device.yaml']);
  assert.equal(entries[0].data.toString('utf8'), `${JSON.stringify(manifest, null, 2)}\n`);
  assert.ok(entries[0].data.equals(manifestBytes(manifest)));
  assert.equal(entries[1].data.toString('utf8'), FILES['plug-one.device.yaml']);
  assert.equal(itemArchiveProblem(manifest, archive), null);

  const opened = openItemArchive(archive);
  assert.equal(opened.problem, null);
  assert.deepEqual(opened.manifest, manifest);
  assert.deepEqual([...opened.files.keys()], ['plug-one.device.yaml', 'more/plug-two.device.yaml']);
  assert.equal(opened.files.get('more/plug-two.device.yaml').toString('utf8'), FILES['more/plug-two.device.yaml']);
});

test('an archive is taken only when it is the one made from the manifest and its files', () => {
  const manifest = manifestOf(FILES);
  const entries = readArchive(itemArchive(manifest, dataOf(FILES))).entries;
  const [inside, one, two] = entries;
  const problem = (list) => itemArchiveProblem(manifest, makeArchive(list));

  assert.equal(problem([inside, one, two]), null);
  // A file with other bytes, or missing.
  assert.match(problem([inside, { name: one.name, data: bytesOf('format: 1\nid: acme.other\n') }, two]), /holds plug-one\.device\.yaml with the SHA-256 [0-9a-f]{64}; the manifest says [0-9a-f]{64}/);
  assert.match(problem([inside, one]), /does not hold more\/plug-two\.device\.yaml, which the manifest lists/);
  // One file more, the same file twice, another order.
  assert.match(problem([inside, one, two, { name: 'extra.sh', data: bytesOf('#!/bin/sh\n') }]), /is not the archive of the manifest and its files/);
  assert.match(problem([inside, one, two, two]), /holds more\/plug-two\.device\.yaml twice/);
  assert.match(problem([inside, two, one]), /is not the archive of the manifest and its files/);
  assert.match(problem([one, two, inside]), /is not the archive of the manifest and its files/);
  // Another manifest inside, or none: what is inside is this manifest, as it is written here.
  assert.match(problem([{ name: MANIFEST_NAME, data: manifestBytes({ ...manifest, name: 'Something else' }) }, one, two]), /is not the archive of the manifest and its files/);
  assert.match(problem([{ name: MANIFEST_NAME, data: bytesOf(JSON.stringify(manifest)) }, one, two]), /is not the archive of the manifest and its files/);
  assert.match(problem([one, two]), /is not the archive of the manifest and its files/);
  // A header that says something of its own: a time, an owner.
  const dated = itemArchive(manifest, dataOf(FILES));
  dated.write('14712345670\0', 136, 'ascii');
  assert.match(itemArchiveProblem(manifest, sumAgain(dated, 0)), /is not the archive of the manifest and its files/);
  const owned = itemArchive(manifest, dataOf(FILES));
  owned.write('root', 265, 'ascii');
  assert.match(itemArchiveProblem(manifest, sumAgain(owned, 0)), /is not the archive of the manifest and its files/);
  // Not an archive at all.
  assert.match(itemArchiveProblem(manifest, bytesOf(FILES['plug-one.device.yaml'])), /is not a tar archive/);
});

test('an item\'s file is opened only when its own manifest accounts for all of it', () => {
  const opened = (list) => openItemArchive(makeArchive(list)).problem;
  const file = { name: 'a.device.yaml', data: bytesOf('id: a\n') };
  const inside = (manifest) => ({ name: MANIFEST_NAME, data: manifestBytes(manifest) });
  const listing = (...paths) => ({ files: paths.map((path) => ({ path, sha256: sha256(file.data) })) });

  assert.equal(opened([inside(listing('a.device.yaml')), file]), null);
  assert.match(opened([file]), /holds no manifest\.json/);
  assert.match(opened([{ name: MANIFEST_NAME, data: bytesOf('{') }, file]), /holds a manifest\.json that cannot be read/);
  assert.match(opened([{ name: MANIFEST_NAME, data: bytesOf('[]\n') }, file]), /holds a manifest\.json that lists no files/);
  assert.match(opened([inside({ files: [] }), file]), /lists 0 files; an item holds 1 to 32/);
  assert.match(opened([inside(listing(...Array.from({ length: 33 }, (_, i) => `f${i}.device.yaml`))), file]), /lists 33 files; an item holds 1 to 32/);
  assert.match(opened([inside(listing('../a.device.yaml')), file]), /lists the path "\.\.\/a\.device\.yaml", which has a part that is empty, "\." or "\.\."/);
  assert.match(opened([inside(listing(MANIFEST_NAME)), file]), /is the manifest itself/);
  assert.match(opened([inside(listing('a.device.yaml', 'a.device.yaml')), file]), /a\.device\.yaml is listed twice/);
  assert.match(opened([inside(listing('a.device.yaml')), file, { name: 'b.device.yaml', data: file.data }]), /is not the archive of the manifest and its files/);
  assert.match(opened([inside(listing('a.device.yaml', 'b.device.yaml')), file]), /does not hold b\.device\.yaml/);
  assert.match(opened([{ name: MANIFEST_NAME, data: Buffer.concat([bytesOf('{"files":[],"pad":"'), Buffer.alloc(70 * 1024, 0x61), bytesOf('"}')]) }, file]), /holds a manifest\.json of more than 65536 bytes/);
});
