// The numbers and words this repository writes down of HomeSM's contract
// (lib/policy.mjs), compared with the pinned schemas; and the pinned copy
// itself, compared with the main project when its tree is beside this
// repository.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { contractsDir, repoRoot, treeDir } from '../lib/contracts.mjs';
import { LOGIN } from '../lib/names.mjs';
import { PINNED_FILE, pinnedDigest, pinnedPlaces } from '../lib/pinned.mjs';
import * as policy from '../lib/policy.mjs';
import { ITEM, PUBLISHER, VERSION } from '../lib/repo.mjs';

const schema = (name) => JSON.parse(readFileSync(join(contractsDir(), 'schemas', `${name}.schema.json`), 'utf8'));

test("the catalogue's and the manifest's numbers are the pinned schemas'", () => {
  const catalogue = schema('catalogue');
  assert.equal(catalogue.properties.items.maxItems, policy.CATALOGUE_ITEMS_MOST);
  assert.equal(catalogue.properties.withdrawn.maxItems, policy.WITHDRAWN_MOST);
  assert.equal(catalogue.properties.withdrawn.items.properties.reason.maxLength, policy.REASON_CHARACTERS_MOST);
  assert.equal(catalogue.properties.blocked.maxItems, policy.BLOCKED_MOST);
  assert.equal(catalogue.properties.blocked.items.properties.reason.maxLength, policy.REASON_CHARACTERS_MOST);
  assert.equal(catalogue.$defs.item.properties.versions.maxItems, policy.VERSIONS_MOST);
  assert.equal(schema('app-release').properties.file.properties.size.maximum, policy.APP_FILE_MAX_BYTES);
  assert.equal(catalogue.$defs.address.maxLength, policy.ADDRESS_CHARACTERS_MOST);
  assert.equal(catalogue.$defs.item.properties.versions.items.properties.size.maximum, policy.ITEM_FILE_MAX_BYTES);
  assert.deepEqual([...catalogue.$defs.item.properties.level.enum].sort(), [...policy.LEVELS].sort());
  assert.equal(catalogue.$defs.item.properties.tested_with.maxItems, policy.TESTED_WITH_MOST);
  assert.equal(catalogue.$defs.item.properties.tested_with.items.maxLength, policy.TESTED_WITH_CHARACTERS_MOST);
  // A catalogue does not end: its schema asks for no expiry and names none.
  assert.deepEqual(catalogue.required, ['kind', 'issued', 'items', 'withdrawn']);
  assert.equal(catalogue.properties.expires, undefined);
  assert.equal(catalogue.$defs.item_id.pattern, ITEM.source);
  const manifest = schema('manifest');
  assert.equal(manifest.properties.id.pattern, ITEM.source);
  assert.equal(manifest.properties.publisher.properties.id.pattern, PUBLISHER.source);
  assert.equal(manifest.properties.name.maxLength, policy.NAME_CHARACTERS_MOST);
  assert.equal(manifest.properties.summary.maxLength, policy.SUMMARY_CHARACTERS_MOST);
  assert.ok(policy.OPEN_KINDS.every((kind) => manifest.properties.item.enum.includes(kind)));
  assert.ok(VERSION.test(policy.FIRST_VERSION));
  // An id holds a GitHub login in lower case: hyphens, digits first, 39 characters.
  for (const login of ['octo-cat', 'a', '0day', 'a'.repeat(39)]) {
    assert.ok(LOGIN.test(login) && PUBLISHER.test(login) && ITEM.test(`${login}.item`), login);
  }
  assert.ok(!ITEM.test('Octo-Cat.item') && !ITEM.test(`${'a'.repeat(40)}.item`) && !LOGIN.test('-a') && !LOGIN.test('a--b') && !LOGIN.test('a_b'));
});

test('the pinned copy is whole, and says what it is a copy of', () => {
  const pinned = JSON.parse(readFileSync(join(contractsDir(), PINNED_FILE), 'utf8'));
  assert.equal(pinned.sha256, pinnedDigest(contractsDir()), `${PINNED_FILE} does not describe the files beside it: run node tools/pin-contracts.mjs`);
  for (const place of pinnedPlaces(contractsDir())) assert.ok(existsSync(join(contractsDir(), ...place.split('/'))), place);
  assert.ok(pinned.capabilities > 50 && /^\d+\.\d+\.\d+/.test(pinned.homesm));
});

const beside = existsSync(join(treeDir(), 'contracts', 'schemas', 'manifest.schema.json'));
test("the pinned copy is the main project's, when that is beside this repository", { skip: !beside && `the main project is not at ${treeDir()}` }, () => {
  const done = spawnSync(process.execPath, [join(repoRoot, 'tools', 'pin-contracts.mjs'), '--check'], { encoding: 'utf8' });
  assert.equal(done.status, 0, done.stderr);
  // The words a label keeps for itself, the catalogue's largest size and how far ahead its time may be are the home's own.
  const crates = join(treeDir(), 'crates');
  const home = readdirSync(crates)
    .map((name) => join(crates, name, 'src', 'catalogue.rs'))
    .filter((file) => existsSync(file))
    .map((file) => readFileSync(file, 'utf8'))
    .find((text) => text.includes('const RESERVED_WORDS'));
  const words = /RESERVED_WORDS: \[&str; \d+\] = \[([^\]]+)\]/.exec(home)?.[1].match(/[a-z]+/g);
  assert.deepEqual(words, policy.RESERVED_WORDS);
  assert.equal(Number(/CATALOGUE_MAX_BYTES: usize = (\d+) \* 1024 \* 1024;/.exec(home)?.[1]) * 1024 ** 2, policy.CATALOGUE_MAX_BYTES);
  assert.equal(Number(/ISSUED_AHEAD_MAX_SECONDS: u64 = ([\d_]+);/.exec(home)?.[1].replaceAll('_', '')), policy.ISSUED_AHEAD_MOST_SECONDS);
  // How large an app's two files may be is what the contract's page says.
  const apps = readFileSync(join(treeDir(), 'docs', 'contracts', 'apps.md'), 'utf8');
  for (const [value, unit] of [[policy.APP_FILE_MAX_BYTES / 1024 ** 2, 'MiB'], [policy.APP_RELEASE_MAX_BYTES / 1024, 'KiB']]) {
    assert.ok(apps.includes(`${value} ${unit}`), `${value} ${unit}`);
  }
});

test('REVIEWING.md says what stands under a password field and that no text reads as HomeSM’s own', () => {
  const reviewing = readFileSync(join(repoRoot, 'REVIEWING.md'), 'utf8').replace(/\s+/g, ' ');
  // A home shows the author's explanation, then HomeSM's sentence of where the setting goes.
  assert.match(reviewing, /then HomeSM's own sentence, after "HomeSM: ", which names every place the setting goes/);
  assert.match(reviewing, /the author's explanation says nothing about where the password or the key goes/);
  assert.match(reviewing, /no text of an item[^.]*reads as HomeSM's own words/);
});
