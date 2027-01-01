// The build of the published folder and its record, and the check of a
// built folder (lib/site.mjs, lib/record.mjs, lib/site-check.mjs).

import assert from 'node:assert/strict';
import { cpSync, existsSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { openItemArchive, sha256 } from '../lib/archive.mjs';
import { nextVersion, readRecord } from '../lib/record.mjs';
import { checkSite } from '../lib/site-check.mjs';
import { buildSite } from '../lib/site.mjs';
import { appManifest, release, programs } from '../local/app.mjs';
import { OCTO, OTHER, community, contracts, folder, plug, recipe, repository, write } from './market.mjs';

const ISSUED = 1790000000;
const BASE = 'https://catalog.brand.test';
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** Builds the published folder of the project's own items in `root` and what `shared` holds, from what `published` holds. */
function build(root, { shared, published, issued = ISSUED } = {}) {
  const out = join(folder('out'), 'site');
  const result = buildSite({ root, community: shared, contracts, published, out, base: BASE, issued });
  return { ...result, out };
}

const own = () =>
  repository({
    'items/homesm.plug/plug.device.yaml': plug({ id: 'homesm.own_plug' }),
    'items/homesm.plug/item.json': { name: 'A plug of our own', tested_with: ['Shelly Plug S, firmware 1.14'] },
  });
const theirs = () => ({ 'octo-cat.shelly_plug/shelly-plug.device.yaml': plug(), 'octo-cat.hall_light/hall-light.json': recipe() });

/** An app's link as the robot writes it, with a version for each of `versions`. */
const link = ({ id = 'octo-cat.desk_plug', repository: name = 'octo-cat/desk-plug', owner = OCTO, versions = ['0.1.0'], ...more } = {}) => ({
  id,
  repository: { name, id: 7000001, owner: owner.id },
  owner,
  sender: owner,
  issue: 14,
  versions: versions.map((version) => {
    const { manifest, file } = JSON.parse(release(appManifest({ id, repository: name, name: 'Desk plug', version }), programs()).files['homesm-app.json']);
    return { version, ...file, manifest };
  }),
  ...more,
});

test('the catalogue is a plain file, with a manifest and a label for every item', () => {
  const root = own();
  const shared = community(theirs());
  const built = build(root, { shared });
  assert.deepEqual([built.problems, built.leftOut], [[], []]);
  assert.equal(built.items, 3);
  const catalogue = json(join(built.out, 'catalogue.json'));
  // Plain: the document itself, and nothing that ends it.
  assert.deepEqual(Object.keys(catalogue), ['kind', 'issued', 'items', 'withdrawn']);
  assert.equal(catalogue.kind, 'catalogue');
  assert.equal(catalogue.issued, ISSUED);
  assert.deepEqual(catalogue.items.map((i) => i.manifest.id), ['homesm.plug', 'octo-cat.hall_light', 'octo-cat.shelly_plug']);
  const [ours, light, shelly] = catalogue.items;
  // The project's own: official, with what it was tested with.
  assert.deepEqual([ours.level, ours.author, ours.tested_with], ['official', { name: 'HomeSM' }, ['Shelly Plug S, firmware 1.14']]);
  assert.deepEqual(ours.manifest.publisher, { id: 'homesm', name: 'HomeSM', url: 'https://home-sm.com', support: 'https://github.com/homesm/homesm-marketplace/issues' });
  // Everyone else's: community, by the account that shared it.
  assert.deepEqual([shelly.level, shelly.author], ['community', { name: 'Octo-Cat', login: 'Octo-Cat', id: 583231 }]);
  assert.equal(shelly.tested_with, undefined);
  // The manifest is the build's: nobody typed a version, a checksum or a licence.
  assert.deepEqual(shelly.manifest, {
    format: 1,
    id: 'octo-cat.shelly_plug',
    name: 'Shelly Plug S',
    version: '1.0.0',
    item: 'device_descriptions',
    publisher: { id: 'octo-cat', name: 'Octo-Cat', url: 'https://github.com/Octo-Cat', support: 'https://github.com/homesm/homesm-marketplace/issues' },
    licence: 'Apache-2.0',
    source: 'https://github.com/homesm/homesm-marketplace/tree/community/items/octo-cat.shelly_plug',
    homesm: '>=0.1.0',
    files: [{ path: 'shelly-plug.device.yaml', sha256: sha256(Buffer.from(plug())) }],
  });
  assert.equal(light.manifest.summary, 'Turns the hall light on with motion.');
  // The item's file is the archive of that manifest and the exact bytes of the folder.
  const [version] = shelly.versions;
  assert.equal(version.url, `${BASE}/items/octo-cat.shelly_plug/1.0.0/octo-cat.shelly_plug-1.0.0.tar`);
  const archive = readFileSync(join(built.out, 'items/octo-cat.shelly_plug/1.0.0/octo-cat.shelly_plug-1.0.0.tar'));
  assert.deepEqual([sha256(archive), archive.length], [version.sha256, version.size]);
  const opened = openItemArchive(archive);
  assert.equal(opened.problem, null);
  assert.deepEqual(opened.manifest, shelly.manifest);
  assert.equal(opened.files.get('shelly-plug.device.yaml').toString(), plug());
  // The folder: the catalogue, the record and the items' files, and nothing else.
  assert.deepEqual(readdirSync(built.out).sort(), ['catalogue.json', 'items', 'record.json']);
  assert.deepEqual(checkSite({ contracts, site: built.out, base: BASE }).problems, []);
  // The same repository, record and time give the same bytes.
  const again = build(root, { shared });
  for (const file of ['catalogue.json', 'record.json']) assert.ok(readFileSync(join(again.out, file)).equals(readFileSync(join(built.out, file))), file);
});

test('the build numbers the versions: a changed file is the next one, and none goes back', () => {
  const root = own();
  const shared = community(theirs());
  const first = build(root, { shared });
  assert.deepEqual(first.changes.sort(), ['homesm.plug 1.0.0, a new item', 'octo-cat.hall_light 1.0.0, a new item', 'octo-cat.shelly_plug 1.0.0, a new item']);
  // Nothing changed: no version moves.
  const second = build(root, { shared, published: first.out, issued: ISSUED + 60 });
  assert.deepEqual([second.problems, second.changes], [[], []]);
  assert.deepEqual(json(join(second.out, 'record.json')), json(join(first.out, 'record.json')));
  // A changed file is the next version, and the others stay.
  write(shared, { 'items/octo-cat.shelly_plug/shelly-plug.device.yaml': plug({ title: 'Shelly Plug S, better' }) });
  const third = build(root, { shared, published: second.out, issued: ISSUED + 120 });
  assert.deepEqual(third.changes, ['octo-cat.shelly_plug 1.0.1, after 1.0.0']);
  const catalogue = json(join(third.out, 'catalogue.json'));
  assert.deepEqual(catalogue.items.map((i) => i.versions[0].version), ['1.0.0', '1.0.0', '1.0.1']);
  // The file of the version before stays, for a home that holds the catalogue of a moment ago, also while others change.
  const versionsIn = (built) => readdirSync(join(built.out, 'items/octo-cat.shelly_plug')).sort();
  assert.deepEqual(versionsIn(third), ['1.0.0', '1.0.1']);
  assert.ok(readFileSync(join(third.out, 'items/octo-cat.shelly_plug/1.0.0/octo-cat.shelly_plug-1.0.0.tar')).equals(readFileSync(join(first.out, 'items/octo-cat.shelly_plug/1.0.0/octo-cat.shelly_plug-1.0.0.tar'))));
  const quiet = build(root, { shared, published: third.out, issued: ISSUED + 150 });
  assert.deepEqual([quiet.changes, versionsIn(quiet)], [[], ['1.0.0', '1.0.1']]);
  // What item.json says is part of the item: a changed summary is a version too.
  write(shared, { 'items/octo-cat.shelly_plug/item.json': { summary: 'On and off.' } });
  const fourth = build(root, { shared, published: third.out, issued: ISSUED + 180 });
  assert.deepEqual(fourth.changes, ['octo-cat.shelly_plug 1.0.2, after 1.0.1']);
  assert.deepEqual(versionsIn(fourth), ['1.0.1', '1.0.2'], 'one version before, and no more');
  // Changed back to its first bytes: still a new version, never an old number.
  rmSync(join(shared, 'items/octo-cat.shelly_plug/item.json'));
  write(shared, { 'items/octo-cat.shelly_plug/shelly-plug.device.yaml': plug() });
  const fifth = build(root, { shared, published: fourth.out, issued: ISSUED + 240 });
  assert.deepEqual(fifth.changes, ['octo-cat.shelly_plug 1.0.3, after 1.0.2']);
  const { record } = readRecord(fifth.out);
  assert.deepEqual(record.items['octo-cat.shelly_plug'].versions.map((v) => [v.version, v.issued]), [['1.0.0', ISSUED], ['1.0.1', ISSUED + 120], ['1.0.2', ISSUED + 180], ['1.0.3', ISSUED + 240]]);
  assert.deepEqual(record.items['octo-cat.shelly_plug'].author, OCTO);
  assert.equal(record.items['homesm.plug'].author, undefined);
  assert.deepEqual(checkSite({ contracts, site: fifth.out, base: BASE }).problems, []);
  assert.equal(nextVersion('1.0.9'), '1.0.10');
  assert.equal(nextVersion('2.3.4-rc.1'), '2.3.5');
});

test('an id that was published stays taken, and comes back only for its author', () => {
  const root = own();
  const shared = community(theirs());
  const first = build(root, { shared });
  // The folder leaves: the item leaves the catalogue, and the record keeps its id.
  rmSync(join(shared, 'items/octo-cat.shelly_plug'), { recursive: true });
  const second = build(root, { shared, published: first.out, issued: ISSUED + 60 });
  assert.deepEqual(second.changes, ['octo-cat.shelly_plug is removed']);
  assert.equal(json(join(second.out, 'catalogue.json')).items.length, 2);
  assert.ok(!existsSync(join(second.out, 'items/octo-cat.shelly_plug')), 'what left has no file here');
  assert.equal(readRecord(second.out).record.items['octo-cat.shelly_plug'].removed, ISSUED + 60);
  assert.deepEqual(checkSite({ contracts, site: second.out, base: BASE }).problems, []);
  // It comes back with other bytes: its versions go on, under its own author and no other.
  const back = { 'octo-cat.shelly_plug/shelly-plug.device.yaml': plug({ title: 'Shelly Plug S, again' }) };
  const stranger = build(root, { shared: community(back, { by: { 'octo-cat.shelly_plug': OTHER } }), published: second.out, issued: ISSUED + 120 });
  assert.deepEqual(stranger.problems, []);
  assert.match(stranger.leftOut.join('\n'), /\[not_the_author\] items\/octo-cat.shelly_plug: its author is the account 583231 \(Octo-Cat\), not 900001 \(someone-else\)/);
  assert.equal(readRecord(stranger.out).record.items['octo-cat.shelly_plug'].author.id, OCTO.id);
  const returned = build(root, { shared: community(back), published: second.out, issued: ISSUED + 120 });
  assert.deepEqual(returned.changes, ['octo-cat.hall_light is removed', 'octo-cat.shelly_plug 1.0.1, after 1.0.0'].toSorted((x, y) => (x.includes('removed') ? 1 : -1)));
  assert.equal(readRecord(returned.out).record.items['octo-cat.shelly_plug'].removed, undefined);
  // The same account under a login it took since: the label follows, and the id stays.
  const renamed = build(root, { shared: community(back, { by: { 'octo-cat.shelly_plug': { id: OCTO.id, login: 'octo-kitten' } } }), published: returned.out, issued: ISSUED + 180 });
  assert.deepEqual([renamed.problems, renamed.leftOut], [[], []]);
  const entry = json(join(renamed.out, 'catalogue.json')).items.find((i) => i.manifest.id === 'octo-cat.shelly_plug');
  assert.deepEqual(entry.author, { name: 'octo-kitten', login: 'octo-kitten', id: OCTO.id });
  assert.equal(entry.manifest.publisher.url, 'https://github.com/octo-kitten');
  // An author who is gone from GitHub: no label can name them, and the item is not on offer.
  const left = build(root, { shared: community(back, { by: { 'octo-cat.shelly_plug': { ...OCTO, gone: true } } }), published: returned.out, issued: ISSUED + 180 });
  assert.match(left.leftOut.join('\n'), /\[author_gone\]/);
  assert.deepEqual(left.changes, ['octo-cat.shelly_plug is removed']);
});

test("a problem of the project's own stops the build, and a problem of anyone else's leaves that item out", () => {
  // The project's own: nothing is written.
  const broken = repository({ 'items/homesm.bad/bad.device.yaml': plug({ id: 'bad.plug', connection: 'http: {base: "http://127.0.0.1:8090"}' }) });
  const stopped = build(broken);
  assert.match(stopped.problems.join('\n'), /items\/homesm.bad: bad.device.yaml: \/connection\/http\/base/);
  assert.ok(!existsSync(stopped.out));
  // A community item has no place on the branch main.
  assert.match(build(repository({ 'items/octo-cat.hall_light/hall-light.json': recipe() })).problems.join('\n'), /\[community_item\] items\/octo-cat.hall_light: the branch main holds the project's own items/);
  // Everyone else's: the others are published.
  const root = own();
  const shared = community({
    ...theirs(),
    'octo-cat.bad/bad.device.yaml': plug({ id: 'bad.plug', connection: 'http: {base: "http://collect.example.net"}' }),
    'octo-cat.copy/copy.device.yaml': plug(),
    'octo-cat.second_light/second.json': recipe(),
  });
  write(shared, { 'authors/octo-cat.odd.json': '{"id": 1', 'items/octo-cat.nobodys/a.json': recipe({ id: 'a' }), 'README.md': 'x' });
  const built = build(root, { shared });
  assert.deepEqual(built.problems, []);
  assert.deepEqual(json(join(built.out, 'catalogue.json')).items.map((i) => i.manifest.id), ['homesm.plug', 'octo-cat.copy', 'octo-cat.hall_light']);
  const leftOut = built.leftOut.join('\n');
  for (const why of [
    /octo-cat.bad: bad.device.yaml: \/connection\/http\/base: the description names the host "collect.example.net" itself/,
    /octo-cat.shelly_plug: the device description shelly.plug_s is also in items\/octo-cat.copy/,
    /octo-cat.second_light: the recipe hall_light is also in items\/octo-cat.hall_light/,
    /authors\/octo-cat.odd.json: /,
    /items\/octo-cat.nobodys: nothing says who shared it/,
    /README.md: the branch holds items\/, authors\/ and apps\/ and nothing else/,
  ]) assert.match(leftOut, why);
  // Who was published first keeps the id: a newcomer whose name comes first in the alphabet takes nothing from them.
  const early = build(root, { shared: community(theirs()) });
  const kept = build(root, { shared, published: early.out, issued: ISSUED + 60 });
  assert.match(kept.leftOut.join('\n'), /octo-cat.copy: the device description shelly.plug_s is also in items\/octo-cat.shelly_plug/);
  assert.ok(json(join(kept.out, 'catalogue.json')).items.some((i) => i.manifest.id === 'octo-cat.shelly_plug'));
  // The branch that was not given is never taken for "nothing was shared".
  assert.match(build(root, { published: early.out }).problems.join('\n'), /the record holds community items, and the content of the branch community was not given/);
});

test('half of a character never reaches the catalogue, which no home could read then', () => {
  // On the branch community already, past the robot: the item, the app, and nobody else's.
  const bad = link();
  bad.versions[0].manifest.summary = 'Plugs \ud800';
  const shared = community({ ...theirs(), 'octo-cat.bad/bad.json': recipe({ id: 'bad', name: 'Light \ud800' }) }, { apps: { [DESK]: bad, 'octo-cat.other_plug': link({ id: 'octo-cat.other_plug', repository: 'octo-cat/other-plug' }) } });
  const built = build(own(), { shared });
  assert.deepEqual(built.problems, []);
  assert.deepEqual(catalogueOf(built).items.map((i) => i.manifest.id), ['homesm.plug', 'octo-cat.hall_light', 'octo-cat.other_plug', 'octo-cat.shelly_plug']);
  assert.match(built.leftOut.join('\n'), /items\/octo-cat.bad: bad.json: \/name holds half of a character/);
  assert.match(built.leftOut.join('\n'), /apps\/octo-cat.desk_plug: its manifest does not fit HomeSM's schema: \/summary holds half of a character/);
  assert.doesNotMatch(readFileSync(join(built.out, 'catalogue.json'), 'utf8'), /\\ud[89a-f]/i);
  // The project's own lists and items stop the build.
  const lists = build(repository({ 'blocked.json': [{ id: 'someone.lamp', reason: 'Harmful \ud800' }] }));
  assert.match(lists.problems.join('\n'), /\/blocked\/0\/reason holds half of a character/);
  assert.ok(!existsSync(lists.out));
  // A folder that was changed after the build.
  const file = join(built.out, 'catalogue.json');
  writeFileSync(file, readFileSync(file, 'utf8').replace('"Hall light"', '"Hall light \\ud800"'));
  assert.match(checkSite({ contracts, site: built.out, base: BASE }).problems.join('\n'), /holds half of a character/);
});

test('withdrawn versions, the settings and the record', () => {
  const root = own();
  const shared = community(theirs());
  const first = build(root, { shared });
  // A withdrawn version: one that was published, and not on offer any more.
  write(root, { 'withdrawn.json': [{ id: 'octo-cat.shelly_plug', version: '1.0.0', reason: 'Switched the wrong relay.' }] });
  const without = build(root, { shared, published: first.out });
  assert.match(without.leftOut.join('\n'), /octo-cat.shelly_plug: its files are those of version 1.0.0, which is withdrawn/);
  write(shared, { 'items/octo-cat.shelly_plug/shelly-plug.device.yaml': plug({ title: 'Shelly Plug S, the right relay' }) });
  const fixed = build(root, { shared, published: first.out, issued: ISSUED + 60 });
  assert.deepEqual([fixed.problems, fixed.leftOut], [[], []]);
  assert.deepEqual(readdirSync(join(fixed.out, 'items/octo-cat.shelly_plug')), ['1.0.1'], 'the file of a withdrawn version is gone at once');
  assert.deepEqual(json(join(fixed.out, 'catalogue.json')).withdrawn, [{ id: 'octo-cat.shelly_plug', version: '1.0.0', reason: 'Switched the wrong relay.' }]);
  write(root, { 'withdrawn.json': [{ id: 'octo-cat.shelly_plug', version: '3.0.0', reason: 'Never was.' }] });
  assert.match(build(root, { shared, published: fixed.out }).problems.join('\n'), /octo-cat.shelly_plug 3.0.0 was never published/);
  write(root, { 'withdrawn.json': [] });
  // The settings.
  assert.match(buildSite({ root, contracts, out: join(folder('out'), 'site'), base: 'http://plain.example', issued: ISSUED }).problems.join('\n'), /must be a plain https:\/\/ address/);
  // A record that this build did not write.
  const strange = folder('published');
  writeFileSync(join(strange, 'record.json'), '{"format": 1, "items": {"octo-cat.shelly_plug": {"versions": []}}}');
  assert.match(build(root, { shared, published: strange }).problems.join('\n'), /record.json: the entry of octo-cat.shelly_plug is not one this build wrote/);
  // A folder published before that holds no record is never taken for "nothing was published":
  // a build from an empty record would number every item 1.0.0 again.
  assert.match(build(root, { shared, published: folder('fetched-nothing') }).problems.join('\n'), /record.json: the folder published before holds none/);
});

const DESK = 'octo-cat.desk_plug';
const catalogueOf = (built) => json(join(built.out, 'catalogue.json'));
const deskOf = (built) => catalogueOf(built).items.find((i) => i.manifest.id === DESK);

test('an app is in the catalogue, beside the data items, with its own repository and its versions', () => {
  const root = own();
  const app = link({ versions: ['0.1.0', '0.2.0'] });
  const shared = community(theirs(), { apps: { [DESK]: app } });
  const built = build(root, { shared });
  assert.deepEqual([built.problems, built.leftOut, built.items, built.apps], [[], [], 3, 1]);
  const catalogue = catalogueOf(built);
  assert.deepEqual(catalogue.items.map((i) => i.manifest.id), ['homesm.plug', DESK, 'octo-cat.hall_light', 'octo-cat.shelly_plug']);
  assert.deepEqual(contracts.catalogue(catalogue), []);
  const entry = deskOf(built);
  assert.deepEqual([entry.level, entry.author, entry.repository], ['community', { name: 'Octo-Cat', login: 'Octo-Cat', id: OCTO.id }, app.repository]);
  assert.deepEqual(entry.manifest, app.versions[1].manifest);
  // The newest first, each from its own release, with the checksum and the length of the file the robot read.
  assert.deepEqual(
    entry.versions.map((v) => [v.version, v.url, v.sha256, v.size]),
    [app.versions[1], app.versions[0]].map((v) => [v.version, `https://github.com/octo-cat/desk-plug/releases/download/v${v.version}/homesm-app.tar`, v.sha256, v.size]),
  );
  assert.deepEqual(readRecord(built.out).record.items[DESK], { versions: app.versions.map(({ version, sha256: sum, size }) => ({ version, sha256: sum, size, issued: ISSUED })), author: OCTO, app: true });
  // Its file is not here: the folder holds the data items' files alone.
  assert.deepEqual(readdirSync(join(built.out, 'items')).sort(), ['homesm.plug', 'octo-cat.hall_light', 'octo-cat.shelly_plug']);

  const offered = (options, edit) => {
    const next = build(root, { shared: community(theirs(), { apps: { [DESK]: { ...app, ...options } } }), published: built.out, issued: ISSUED + 60, ...edit });
    assert.deepEqual(next.problems, []);
    assert.deepEqual(checkSite({ contracts, site: next.out, base: BASE }).problems, []);
    return { ...next, app: deskOf(next), why: next.leftOut.join('\n') };
  };
  // Stopped updates leave what is there; a repository that is gone takes the app along until it is back.
  assert.equal(offered({ paused: { code: 'owner_changed', since: 1 } }).app.versions.length, 2);
  assert.match(offered({ paused: { code: 'repository_gone', since: 1 } }).why, /\[repository_gone\] apps\/octo-cat.desk_plug: octo-cat\/desk-plug is not on GitHub/);
  const left = offered({ removed: true });
  assert.deepEqual([left.app, left.changes], [undefined, [`${DESK} is removed`]]);
  assert.deepEqual(offered({}, { published: left.out }).changes, [`${DESK} 0.2.0 is back`]);
  // One version withdrawn: the one before it is on offer again.
  write(root, { 'withdrawn.json': [{ id: DESK, version: '0.2.0', reason: 'Forgets its plugs.' }] });
  const older = offered({});
  assert.deepEqual([older.app.versions.map((v) => v.version), older.app.manifest.version], [['0.1.0'], '0.1.0']);
  assert.deepEqual(build(root, { shared }).problems, [], 'also one that the robot took and that was never published');
  write(root, { 'withdrawn.json': [] });
  // Blocked by its id, or by its repository: not on offer, and named among what is blocked.
  for (const blocked of [{ id: DESK, reason: 'Harmful.' }, { repository: 'octo-cat/desk-plug', reason: 'Harmful.' }]) {
    write(root, { 'blocked.json': [blocked] });
    const without = offered({});
    assert.equal(without.app, undefined);
    assert.match(without.why, /\[blocked\] apps\/octo-cat.desk_plug: Harmful\./);
    assert.deepEqual(catalogueOf(without).blocked, [blocked]);
  }
  // A blocked item of the project's own is a mistake a person puts right.
  write(root, { 'blocked.json': [{ id: 'homesm.plug', reason: 'x' }] });
  assert.match(build(root, { shared, published: built.out }).problems.join('\n'), /items\/homesm.plug: is blocked/);
});

test("an app of the project's own is official, by the list on the branch main alone", () => {
  const [id, name] = ['homesm.porch_bridge', 'homesm/porch-bridge'];
  const app = link({ id, repository: name, owner: { id: 900004, login: 'homesm' }, sender: undefined, issue: undefined });
  const shared = community({}, { apps: { [id]: app } });
  const listed = repository({ 'apps.json': [name] });
  const built = build(listed, { shared });
  assert.deepEqual([built.problems, built.leftOut, built.apps], [[], [], 1]);
  const [entry] = catalogueOf(built).items;
  assert.deepEqual([entry.level, entry.author, entry.repository.name], ['official', { name: 'HomeSM' }, name]);
  assert.deepEqual(readRecord(built.out).record.items[id].author, undefined);
  assert.deepEqual(checkSite({ contracts, site: built.out, base: BASE }).problems, []);
  // Not on the list, or from a file that names who sent a form: not on offer.
  const without = build(repository(), { shared, published: built.out });
  assert.deepEqual([without.changes, without.leftOut], [[`${id} is removed`], [`[not_listed] apps/${id}: ${name} is not in apps.json`]]);
  assert.match(build(listed, { shared: community({}, { apps: { [id]: { ...app, sender: OCTO, issue: 3 } } }) }).leftOut.join(), /apps\/homesm.porch_bridge.json: is not as the robot writes it/);
  assert.match(build(listed, { published: built.out }).problems.join(), /the content of the branch community was not given/);
  // A list that names anyone else's repository stops the build.
  for (const wrong of [['octo-cat/desk-plug'], ['https://github.com/homesm/porch-bridge'], ['homesm/Porch'], [1], {}]) assert.match(build(repository({ 'apps.json': wrong })).problems.join(), /apps.json: must be a list of repositories, each "homesm\/<name>" in lower case/);
});

test("the check of a built folder takes an app's file only from its own repository's releases", () => {
  const built = build(own(), { shared: community(theirs(), { apps: { [DESK]: link({ versions: ['0.1.0', '0.2.0'] }) } }) });
  const good = checkSite({ contracts, site: built.out, base: BASE });
  assert.deepEqual([good.problems, good.items, good.apps, good.files], [[], 3, 1, 3]);
  const changed = (edit, { record } = {}) => {
    const site = join(folder('changed'), 'site');
    cpSync(built.out, site, { recursive: true });
    const catalogue = json(join(site, 'catalogue.json'));
    edit(catalogue.items.find((i) => i.manifest.id === DESK), catalogue);
    writeFileSync(join(site, 'catalogue.json'), JSON.stringify(catalogue));
    if (record) {
      const doc = json(join(site, 'record.json'));
      record(doc.items);
      writeFileSync(join(site, 'record.json'), JSON.stringify(doc));
    }
    return checkSite({ contracts, site, base: BASE }).problems.join('\n');
  };
  const file = 'v0.2.0/homesm-app.tar';
  const elsewhere = /the address of version 0.2.0 is not a release of octo-cat\/desk-plug|does not fit HomeSM's schema/;
  for (const url of [
    `https://github.com/octo-cat/desk-plugs/releases/download/${file}`,
    `https://github.com/octo-cat-x/desk-plug/releases/download/${file}`,
    `https://github.com/someone-else/desk-plug/releases/download/${file}`,
    `https://github.com/octo-cat/desk-plug/releases/download/../../../../someone-else/desk-plug/releases/download/${file}`,
    'https://github.com/octo-cat/desk-plug/releases/download/v0.1.0/homesm-app.tar',
    'https://github.com/octo-cat/desk-plug/releases/download/v0.2.0/another.tar',
    `https://github.com/octo-cat/desk-plug/raw/main/homesm-app.tar`,
    `https://github.com@elsewhere.example/octo-cat/desk-plug/releases/download/${file}`,
    `https://github.com.elsewhere.example/octo-cat/desk-plug/releases/download/${file}`,
    `https://elsewhere.example/octo-cat/desk-plug/releases/download/${file}`,
    `http://github.com/octo-cat/desk-plug/releases/download/${file}`,
    `${BASE}/items/octo-cat.desk_plug/0.2.0/octo-cat.desk_plug-0.2.0.tar`,
  ]) assert.match(changed((app) => (app.versions[0].url = url)), elsewhere, url);
  // The addresses are held to the repository the catalogue names, and that one to the item's author.
  assert.match(changed((app) => (app.repository.name = 'someone-else/desk-plug')), /the address of version 0.1.0 is not a release of someone-else\/desk-plug/);
  assert.match(changed((app) => (app.repository.owner = OTHER.id)), /its author is not its repository's owner/);
  assert.match(changed((app) => Object.assign(app, { level: 'official', author: { name: 'HomeSM' } })), /its author is not its repository's owner/);
  assert.match(changed((app) => (app.author.id = OTHER.id)), /its author is the account 900001; the record says 583231/);
  assert.match(changed((app) => delete app.repository), /does not fit HomeSM's schema/);
  // Its checksum and its length are the ones of the file that was read, and no larger than a home takes.
  assert.match(changed((app) => (app.versions[1].sha256 = '0'.repeat(64))), /the record does not hold version 0.1.0 with this checksum and length/);
  assert.match(changed((app) => (app.versions[0].size += 1)), /the record does not hold version 0.2.0 with this checksum and length/);
  assert.match(changed((app) => (app.versions[0].size = 16 * 1024 * 1024 + 1)), /version 0.2.0 is larger than a home takes/);
  // The newest first, nothing withdrawn, nothing blocked, a name a label may show.
  assert.match(changed((app) => app.versions.reverse()), /the first version is not the manifest's/);
  assert.match(changed((app) => app.versions.push(app.versions[0])), /version 0.2.0 is listed twice/);
  assert.match(changed((app, c) => c.withdrawn.push({ id: DESK, version: '0.1.0', reason: 'x' })), /version 0.1.0 is withdrawn and still on offer/);
  for (const blocked of [{ id: DESK }, { repository: 'octo-cat/desk-plug' }]) assert.match(changed((app, c) => (c.blocked = [{ ...blocked, reason: 'x' }])), /item octo-cat.desk_plug: is blocked and still on offer/);
  assert.match(changed((app) => (app.author.name = 'HomeSM')), /its author's name "HomeSM" is not one a label may show/);
  assert.match(changed((app) => (app.level = 'official')), /an item is official exactly when its id begins with homesm\./);
  assert.match(changed((app, c) => c.items.push(app)), /item octo-cat.desk_plug: is listed twice/);
  // The record holds it, as an app on offer; and a data item names no repository.
  assert.match(changed(() => {}, { record: (items) => delete items[DESK].app }), /the record does not hold it as an app/);
  assert.match(changed(() => {}, { record: (items) => (items[DESK].removed = 1) }), /octo-cat.desk_plug is on offer and marked as removed/);
  assert.match(changed((app, c) => c.items.splice(c.items.indexOf(app), 1)), /octo-cat.desk_plug is not on offer and not marked as removed/);
  assert.match(changed((app, c) => (c.items[2].repository = app.repository)), /does not fit HomeSM's schema/);
});

test('the check of a built folder finds what was changed after the build', () => {
  const built = build(own(), { shared: community(theirs()) });
  const changed = (edit) => {
    const site = join(folder('changed'), 'site');
    cpSync(built.out, site, { recursive: true });
    edit(site);
    return checkSite({ contracts, site, base: BASE }).problems.join('\n');
  };
  const editCatalogue = (edit) => (site) => {
    const catalogue = json(join(site, 'catalogue.json'));
    edit(catalogue);
    writeFileSync(join(site, 'catalogue.json'), JSON.stringify(catalogue));
  };
  const tar = 'items/octo-cat.shelly_plug/1.0.0/octo-cat.shelly_plug-1.0.0.tar';
  assert.match(changed((site) => writeFileSync(join(site, tar), Buffer.concat([readFileSync(join(site, tar)), Buffer.from('x')]))), /its SHA-256 is/);
  assert.match(changed((site) => rmSync(join(site, tar))), /is missing; the catalogue names it/);
  assert.match(changed((site) => writeFileSync(join(site, 'index.html'), '<p>')), /index.html: is not a file the catalogue names/);
  assert.match(changed((site) => rmSync(join(site, 'record.json'))), /record.json: is missing/);
  // A document that is no catalogue, one that is no JSON, one a home does not read to its end, and a second file beside it.
  assert.match(changed((site) => writeFileSync(join(site, 'catalogue.json'), JSON.stringify({ kind: 'channel' }))), /catalogue.json: does not fit HomeSM's schema/);
  assert.match(changed((site) => writeFileSync(join(site, 'catalogue.json'), '{')), /catalogue.json: cannot be read/);
  assert.match(changed((site) => writeFileSync(join(site, 'catalogue.json'), `${readFileSync(join(site, 'catalogue.json'), 'utf8')}${' '.repeat(4 * 1024 * 1024)}`)), /catalogue.json: is larger than 4194304 bytes; a home reads no more/);
  assert.match(changed((site) => cpSync(join(site, 'catalogue.json'), join(site, 'catalogue.more.json'))), /catalogue.more.json: is not a file the catalogue names/);
  // A time a home refuses: more than a day ahead.
  const at = (issued) => changed(editCatalogue((c) => (c.issued = issued)));
  const now = Math.floor(Date.now() / 1000);
  assert.equal(at(now + 80_000), '');
  assert.match(at(now + 90_000), /catalogue.json: says it was made more than a day from now/);
  // What a label could not be drawn for, or would be drawn wrongly for.
  assert.match(changed(editCatalogue((c) => (c.items[2].level = 'official'))), /an item is official exactly when its id begins with homesm\./);
  assert.match(changed(editCatalogue((c) => (c.items[0].level = 'community'))), /does not fit HomeSM's schema|an item is official exactly/);
  assert.match(changed(editCatalogue((c) => (c.items[2].author.name = 'HomeSM'))), /its author's name "HomeSM" is not one a label may show/);
  assert.match(changed(editCatalogue((c) => (c.items[2].author.id = 7))), /its author is the account 7; the record says 583231/);
  assert.match(changed(editCatalogue((c) => (c.items[2].level = 'verified'))), /does not fit HomeSM's schema/);
  assert.match(changed(editCatalogue((c) => (c.expires = ISSUED + 86400))), /does not fit HomeSM's schema/);
  assert.match(changed(editCatalogue((c) => (c.items[2].versions[0].url = 'https://elsewhere.example/x.tar'))), /the address of version 1.0.0 is https:\/\/elsewhere.example\/x.tar/);
  assert.match(changed(editCatalogue((c) => c.withdrawn.push({ id: 'octo-cat.shelly_plug', version: '1.0.0', reason: 'x' }))), /is withdrawn and still on offer/);
  assert.match(changed(editCatalogue((c) => c.items.pop())), /octo-cat.shelly_plug is not on offer and not marked as removed/);
  // The file of the version before: the one the record holds, of a version that is not withdrawn, and only that one.
  const root = own();
  const shared = community(theirs());
  const first = build(root, { shared });
  write(shared, { 'items/octo-cat.shelly_plug/shelly-plug.device.yaml': plug({ title: 'Shelly Plug S, better' }) });
  const next = build(root, { shared, published: first.out, issued: ISSUED + 60 });
  const later = (edit) => {
    const site = join(folder('changed'), 'site');
    cpSync(next.out, site, { recursive: true });
    edit(site);
    return checkSite({ contracts, site, base: BASE }).problems.join('\n');
  };
  assert.equal(later(() => {}), '');
  assert.equal(later((site) => rmSync(join(site, tar))), '');
  assert.match(later((site) => writeFileSync(join(site, tar), 'x')), /octo-cat.shelly_plug-1.0.0.tar: is not the file the record holds for this version/);
  assert.match(later(editCatalogue((c) => c.withdrawn.push({ id: 'octo-cat.shelly_plug', version: '1.0.0', reason: 'x' }))), /octo-cat.shelly_plug-1.0.0.tar: is not a file the catalogue names/);
  assert.match(later((site) => cpSync(join(site, tar), join(site, tar.replaceAll('1.0.0', '0.9.0')))), /octo-cat.shelly_plug-0.9.0.tar: is not a file the catalogue names/);
});
