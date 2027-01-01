// What people do with the marketplace, one thing after another, in a
// marketplace on this machine (tools/local/market.mjs), and what has to come
// of it: a recipe, a device description, a card, a page and an app, a new
// version of each and of one of the project's own items, and everything that
// must not pass. tools/test/whole.test.mjs runs it as a test, and
// tools/local-marketplace.mjs to make a marketplace a real HomeSM can read.
//
// Every step ends with an assertion or more, so a story that ends is one
// that held.

import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { openItemArchive, sha256 } from '../lib/archive.mjs';
import { appManifest, release, programs } from './app.mjs';
import { MAINTAINER, appBody, shareBody } from './market.mjs';

export const OCTO = { id: 583231, login: 'Octo-Cat' };
export const OTHER = { id: 900001, login: 'someone-else' };
export const BUYER = { id: 900002, login: 'new-owner' };
export const CLUB = { id: 900003, login: 'plug-club', type: 'Organization' };
export const PROJECT = { id: 900004, login: 'homesm', type: 'Organization' };

export const DESCRIPTION = ({ title = 'Shelly Plug S', base = '"http://{host}"', settings = '  host: {type: string, format: hostname, title: Address of the plug}' } = {}) => `format: 1
id: shelly.plug_s_local
maker: Shelly
model: Plug S
title: ${title}
protocol: http
kind: plug
settings:
${settings}
connection:
  http: {base: ${base}}
polls:
  - id: state
    every: PT30S
    http: {method: GET, path: /relay/0}
parts:
  - id: main
    capabilities:
      - capability: onoff
        values:
          "on": {http: {poll: state, pointer: /ison}}
        commands:
          turn_on: {http: {method: GET, path: "/relay/0?turn=on"}}
          turn_off: {http: {method: GET, path: "/relay/0?turn=off"}}
`;
export const RECIPE = ({ id = 'hall_light', name = 'Hall light', description = 'Turns the hall light on with motion.' } = {}) => `${JSON.stringify(
  {
    format: 1,
    type: 'recipe',
    id,
    name,
    description,
    blanks: [
      { id: 'sensor', title: 'Which motion sensor', type: 'value', capability: 'occupancy' },
      { id: 'lights', title: 'Which lights', type: 'group', capability: 'onoff', kind: 'light' },
    ],
    rule: {
      format: 1,
      type: 'rule',
      id,
      name,
      enabled: true,
      mode: { kind: 'restart' },
      when: [{ id: 'motion', kind: 'value_changes', value: { blank: 'sensor' }, to: { bool: true } }],
      then: [{ id: 'on', do: 'command', target: { blank: 'lights' }, capability: 'onoff', command: 'turn_on' }],
    },
  },
  null,
  2,
)}\n`;

export const CARD = ({ name = 'Big dial' } = {}) => `<!doctype html>
<script type="application/json" id="card">
{
  "format": 1,
  "interface": 1,
  "id": "big_dial",
  "name": "${name}",
  "summary": "One temperature on a large dial.",
  "sizes": ["wide", "large"],
  "devices": [{ "id": "value", "name": "What it shows", "capability": "temperature_measurement" }]
}
</script>
<p id="v"></p>
<script>homesm.show((s) => (document.getElementById('v').textContent = s.devices.value?.name ?? ''));</script>
`;

export const PAGE = ({ name = 'Evening' } = {}) => `${JSON.stringify(
  {
    format: 1,
    type: 'page',
    id: 'evening',
    name,
    summary: 'One lamp, and the way to bed.',
    icon: 'moon',
    blanks: [
      { id: 'lamp', type: 'device', name: 'A lamp beside the sofa', kind: 'light' },
      { id: 'night', type: 'scene', name: 'Good night' },
    ],
    cards: [
      { type: 'device', size: 'wide', device: { blank: 'lamp' } },
      { type: 'button', options: { scene: { blank: 'night' } } },
    ],
  },
  null,
  2,
)}\n`;

const ok = (...expected) => Object.fromEntries(expected.map((name) => [name, 'success']));
/** Every job of a publishing that went well. */
const PUBLISHED = ok('build', 'publish');

/**
 * Tells the story in `market`. `app` is a built app `{ manifest, files }` of
 * the repository `octo-cat/desk-plug`, or the smallest program when left
 * out. `say(title, text)` is told each step.
 */
export async function tell(market, { app, say = () => {} }) {
  const { github } = market;
  for (const user of [OCTO, OTHER, BUYER, CLUB, PROJECT]) github.addUser(user);

  /** The catalogue as it is published now, and its items by their ids. */
  const published = async () => {
    const catalogue = JSON.parse(await market.file('published', 'catalogue.json'));
    return { catalogue, items: Object.fromEntries(catalogue.items.map((i) => [i.manifest.id, i])) };
  };
  const versionOf = (item) => item?.versions[0].version;
  const shared = (done, words, reason) => {
    assert.deepEqual(done.results, { ...ok('check', 'add', 'publish'), failed: 'skipped' }, done.log);
    assert.match(done.answer, words, done.answer);
    assert.equal(done.issue.state, 'closed', reason);
    assert.deepEqual(done.published?.results, PUBLISHED, done.published?.log);
  };
  const refused = (done, words) => {
    assert.deepEqual(done.results, { check: 'success', add: 'success', publish: 'skipped', failed: 'skipped' }, done.log);
    assert.match(done.answer, words, done.answer);
    assert.equal(done.issue.state, 'open');
    assert.equal(done.published, undefined, 'a refusal publishes nothing');
  };
  const step = (title, text) => say(title, text);

  // ---- Nothing was published yet: the first publishing makes the branch.
  const first = await market.publish();
  assert.deepEqual(first.results, PUBLISHED, first.log);
  assert.match(first.log, /Nothing was published yet: every item begins at version 1\.0\.0/);
  const own = (await published()).catalogue.items.length;
  assert.ok((await published()).catalogue.items.every((i) => i.level === 'official' && versionOf(i) === '1.0.0'));
  step("The first publishing: HomeSM's own items", `${own} items, every one Official`);

  // ---- A recipe.
  const recipe = await market.send(OCTO, 'Hall light', shareBody({ file: 'hall_light.json', text: RECIPE() }));
  shared(recipe, /\*\*Shared\.\*\*/);
  let now = await published();
  assert.deepEqual([now.items['octo-cat.hall_light'].level, now.items['octo-cat.hall_light'].author], ['community', { name: 'Octo-Cat', login: 'Octo-Cat', id: OCTO.id }]);
  assert.equal(versionOf(now.items['octo-cat.hall_light']), '1.0.0');
  assert.equal(now.items['octo-cat.hall_light'].versions[0].sha256, sha256(await fileOf(market, 'octo-cat.hall_light', '1.0.0')));
  step('Octo-Cat shares a recipe', recipe.answer);

  // ---- A device description: refused, corrected in the same form, taken.
  const wrong = await market.send(OCTO, 'Shelly Plug S', shareBody({ file: 'shelly.plug_s_local.device.yaml', text: DESCRIPTION({ base: '"http://192.168.1.20"' }) }));
  refused(wrong, /Line 11, connection > http > base: The address is written out\./);
  step('Octo-Cat shares a device description with an address written out', wrong.answer);
  const unticked = await market.edit(OCTO, wrong.issue, shareBody({ file: 'shelly.plug_s_local.device.yaml', text: DESCRIPTION(), licence: false }));
  refused(unticked, /tick the box under “Licence”/);
  assert.equal(unticked.answers, 1, 'a refusal takes the place of the one before it');
  const description = await market.edit(OCTO, wrong.issue, shareBody({ file: 'shelly.plug_s_local.device.yaml', text: DESCRIPTION() }));
  shared(description, /\*\*Shared\.\*\*/);
  now = await published();
  assert.equal(versionOf(now.items['octo-cat.shelly_plug_s_local']), '1.0.0');
  assert.equal(await market.file('community', 'items/octo-cat.shelly_plug_s_local/shelly.plug_s_local.device.yaml'), DESCRIPTION().trimEnd(), 'the bytes are the ones the person shared');
  step('… and corrects the text in the same form', description.answer);

  // ---- A card: a page that is in its item's file and nowhere else on the published branch.
  const card = await market.send(OCTO, 'Big dial', shareBody({ file: 'big_dial.card.html', text: CARD() }));
  shared(card, /\*\*Shared\.\*\*/);
  const dial = (await published()).items['octo-cat.big_dial'];
  assert.deepEqual([dial.level, dial.manifest.item, dial.manifest.card], ['community', 'card', { entry: 'big_dial.card.html', card_interface: 1, reads: ['temperature_measurement'] }]);
  assert.equal(String(openItemArchive(await fileOf(market, 'octo-cat.big_dial', '1.0.0')).files.get('big_dial.card.html')), CARD());
  const served = execFileSync('git', ['-C', market.origin, 'ls-tree', '-r', '--name-only', 'refs/heads/published'], { encoding: 'utf8' });
  assert.ok(served.includes('octo-cat.big_dial-1.0.0.tar') && !/\.html?$/m.test(served), served);
  step('Octo-Cat shares a card', card.answer);

  // ---- A page of the home screen.
  const page = await market.send(OCTO, 'Evening', shareBody({ file: 'evening.page.json', text: PAGE() }));
  shared(page, /\*\*Shared\.\*\*/);
  const evening = (await published()).items['octo-cat.evening'];
  assert.deepEqual([evening.level, evening.manifest.item, evening.manifest.name], ['community', 'page', 'Evening']);
  assert.equal(String(openItemArchive(await fileOf(market, 'octo-cat.evening', '1.0.0')).files.get('evening.page.json')), PAGE());
  step('Octo-Cat shares a page', page.answer);

  // ---- The same again, and a new version of each.
  const same = await market.send(OCTO, 'Hall light', shareBody({ file: 'hall_light.json', text: RECIPE() }));
  assert.deepEqual(same.results, { check: 'success', add: 'success', publish: 'skipped', failed: 'skipped' }, same.log);
  assert.match(same.answer, /\*\*Nothing to do\.\*\*/);
  assert.deepEqual([same.issue.state, same.published], ['closed', undefined]);
  step('Octo-Cat sends the same recipe once more', same.answer);
  const older = await published();
  const recipe2 = await market.send(OCTO, 'Hall light', shareBody({ file: 'hall_light.json', text: RECIPE({ description: 'Turns the hall light on with motion, day and night.' }) }));
  shared(recipe2, /\*\*Updated\.\*\*/);
  const description2 = await market.edit(OCTO, wrong.issue, shareBody({ file: 'shelly.plug_s_local.device.yaml', text: DESCRIPTION({ title: 'Shelly Plug S (first generation)' }) }));
  shared(description2, /\*\*Updated\.\*\*/);
  const card2 = await market.edit(OCTO, card.issue, shareBody({ file: 'big_dial.card.html', text: CARD({ name: 'Bigger dial' }) }));
  shared(card2, /\*\*Updated\.\*\*/);
  const page2 = await market.edit(OCTO, page.issue, shareBody({ file: 'evening.page.json', text: PAGE({ name: 'A quiet evening' }) }));
  shared(page2, /\*\*Updated\.\*\*/);
  now = await published();
  assert.deepEqual(['hall_light', 'shelly_plug_s_local', 'big_dial', 'evening'].map((name) => versionOf(now.items[`octo-cat.${name}`])), ['1.0.1', '1.0.1', '1.0.1', '1.0.1']);
  // A home that read the catalogue a moment ago finds the file that one names.
  assert.equal(sha256(await fileOf(market, 'octo-cat.hall_light', '1.0.0')), older.items['octo-cat.hall_light'].versions[0].sha256);
  step('Octo-Cat shares a new version of each', `${recipe2.answer}\n${description2.answer}\n${card2.answer}\n${page2.answer}`);

  // ---- A stranger.
  const copied = await market.send(OTHER, 'Shelly Plug S', shareBody({ file: 'shelly.plug_s_local.device.yaml', text: DESCRIPTION({ title: 'Mine now' }) }));
  refused(copied, /Another item has this id/);
  const before = description2.answers;
  const meddled = await market.edit(OTHER, wrong.issue, shareBody({ file: 'shelly.plug_s_local.device.yaml', text: DESCRIPTION({ title: 'Mine now' }) }));
  assert.deepEqual([meddled.results.check, meddled.results.add, meddled.answers], ['success', 'skipped', before], 'a form another account changed is left alone');
  assert.match(meddled.log, /changed by another account/);
  now = await published();
  assert.equal(now.items['octo-cat.shelly_plug_s_local'].manifest.name, 'Shelly Plug S (first generation)');
  step("A stranger shares Octo-Cat's description, and changes Octo-Cat's form", copied.answer);

  // ---- An issue that is no form, and one whose text would like to be a command.
  const question = await market.send(OTHER, 'A question', 'Does it work with a Zigbee plug?');
  assert.deepEqual([question.results.check, question.results.add, question.answers], ['success', 'skipped', 0]);
  const trick = '$(touch pwned) `touch pwned` ${{ github.token }} "; exit 1; #';
  const tricked = await market.send(OTHER, trick, shareBody({ file: `${trick}.json`, text: `${trick}\n### Licence\n\`\`\`\n@octo-cat [x](https://evil.example)\n` }));
  refused(tricked, /\*\*Not shared yet\.\*\*/);
  assert.ok(!tricked.answer.replace(/(`{3,})text\n[^]*?\n\1/g, '').includes('octo-cat'), tricked.answer);
  // Both forms are done with: the one who sent them closes them.
  for (const { issue } of [tricked, copied]) issue.state = 'closed';
  step('Someone asks a question, and someone tries a trick', tricked.answer);

  // ---- One of the project's own items, by a pull request: a maintainer's alone.
  const place = 'items/homesm.motion_light/item.json';
  const summary = 'Turns lights on with motion, and off when nobody moved for a while.';
  const changed = { [place]: { ...JSON.parse(readFileSync(join(market.main, ...place.split('/')), 'utf8')), summary } };
  const pull = await market.pullRequest(MAINTAINER, changed);
  assert.deepEqual([pull.results.submission, pull.results.tools], ['success', 'skipped'], pull.log);
  assert.match(pull.summary, /- Label in the app: Official · made and maintained by HomeSM\n- Version when merged: 1\.0\.1, after 1\.0\.0\n/);
  const merged = await market.merge(pull);
  assert.deepEqual(merged.results, PUBLISHED, merged.log);
  now = await published();
  const light = now.items['homesm.motion_light'];
  assert.deepEqual([versionOf(light), light.level, light.manifest.summary], ['1.0.1', 'official', summary]);
  // Anybody else's is refused, and nothing of it is run.
  for (const files of [{ [place]: { name: 'Mine now' } }, { 'tools/robot.mjs': '' }, { '.github/workflows/share.yml': '' }]) {
    const other = await market.pullRequest(OTHER, files);
    assert.deepEqual([other.results.submission, other.results.tools], ['failure', 'skipped'], other.log);
    assert.match(other.log, /\[maintainers_only\]/);
  }
  step("A maintainer changes one of the project's own items by a pull request, and someone else tries it", `homesm.motion_light ${versionOf(light)}, Official`);

  // ---- An app.
  const manifest = app?.manifest ?? appManifest({ id: 'octo-cat.desk_plug', repository: 'octo-cat/desk-plug', name: 'Desk plug' });
  const files = app?.files ?? programs();
  const [version1, version2, version3] = [0, 1, 2].map((n) => manifest.version.replace(/\d+$/, (patch) => String(Number(patch) + n)));
  const desk = github.addRepository('Octo-Cat/desk-plug', OCTO);
  const linkDesk = appBody({ repository: 'https://github.com/octo-cat/desk-plug' });
  const none = await market.send(OCTO, 'Desk plug', linkDesk);
  refused(none, /has no release with the file homesm-app.json/);
  desk.releases.push(app?.built ?? release({ ...manifest, version: version1 }, files));
  const stranger = await market.send(OTHER, 'Desk plug', linkDesk);
  refused(stranger, /The repository belongs to Octo-Cat\. That account sends this form\./);
  const linked = await market.edit(OCTO, none.issue, linkDesk);
  shared(linked, /\*\*Added\.\*\*/);
  now = await published();
  const entry = now.items['octo-cat.desk_plug'];
  assert.deepEqual([entry.level, entry.author.id, entry.repository], ['community', OCTO.id, { name: 'octo-cat/desk-plug', id: desk.id, owner: OCTO.id }]);
  assert.equal(entry.versions[0].url, `https://github.com/octo-cat/desk-plug/releases/download/v${version1}/homesm-app.tar`);
  assert.equal(entry.versions[0].sha256, sha256(desk.releases[0].files['homesm-app.tar']));
  assert.match(linked.answer, /Your app is in the Marketplace in a few minutes\./);
  step('Octo-Cat links the repository of an app', `${none.answer}\nA stranger tried it too:\n${stranger.answer}\n${linked.answer}`);

  // ---- Six hours later: nothing new, then a new release.
  const quiet = await market.releases();
  assert.deepEqual([quiet.results, quiet.published], [{ look: 'success', add: 'skipped', publish: 'skipped' }, undefined], quiet.log);
  desk.releases.push(release({ ...manifest, version: version2 }, files));
  const taken = await market.releases();
  assert.deepEqual(taken.results, ok('look', 'add', 'publish'), taken.log);
  assert.match(taken.log, new RegExp(`Taken: octo-cat.desk_plug ${version2}, after ${version1}`));
  assert.deepEqual((await published()).items['octo-cat.desk_plug'].versions.map((v) => v.version), [version2, version1]);
  step('Octo-Cat makes a new release, and the robot takes it', `octo-cat.desk_plug ${version2}`);

  // ---- The file of a version that was published is another one now.
  const good = desk.releases[1];
  desk.releases[1] = release({ ...manifest, version: version2, summary: 'Another file under the same version.' }, files);
  const replaced = await market.releases();
  assert.deepEqual(replaced.results, ok('look', 'add', 'publish'), replaced.log);
  const answerIn = (done) => done.issue.comments.at(-1).body;
  assert.match(answerIn(linked), new RegExp(`Version ${version2} was published before, and its file is another one now`));
  assert.equal((await published()).items['octo-cat.desk_plug'].versions[0].sha256, sha256(good.files['homesm-app.tar']), 'the list keeps the checksum of the file that was checked');
  const told = linked.issue.comments.length;
  await market.releases();
  assert.equal(linked.issue.comments.length, told, 'an author is told once');
  step('Octo-Cat replaces the file of a published version', answerIn(linked));
  desk.releases[1] = good;
  desk.releases.push(release({ ...manifest, version: version3 }, files));
  assert.deepEqual((await market.releases()).results, ok('look', 'add', 'publish'));
  assert.equal(versionOf((await published()).items['octo-cat.desk_plug']), version3);

  // ---- A release whose program is none.
  desk.releases.push(release({ ...manifest, version: '9.0.0' }, { ...files, [`${manifest.module.runs.program}.riscv64`]: Buffer.from('#!/bin/sh\n') }));
  const broken = await market.releases();
  assert.match(answerIn(linked), /\.riscv64 is not a program for riscv64-linux-musl/, broken.log);
  desk.releases.pop();
  step('A release holds a program that is none', answerIn(linked));

  // ---- An organisation's app: anyone may send its form.
  const lamp = github.addRepository('plug-club/lamp-bridge', CLUB);
  const lampManifest = appManifest({ id: 'plug-club.lamp_bridge', repository: 'plug-club/lamp-bridge', name: 'Lamp bridge', summary: 'Lamps behind their own bridge.' });
  const program = programs();
  lamp.releases.push(release(lampManifest, program));
  const club = await market.send(OTHER, 'Lamp bridge', appBody({ repository: 'plug-club/lamp-bridge' }));
  shared(club, /\*\*Added\.\*\*/);

  // ---- Its repository changes hands: no update until a maintainer has looked.
  Object.assign(lamp, { owner: BUYER.id, before: [lamp.name], name: 'new-owner/lamp-bridge' });
  lamp.releases.push(release({ ...lampManifest, version: '0.2.0' }, program));
  const sold = await market.releases();
  assert.match(sold.log, /PAUSED: plug-club.lamp_bridge: owner_changed/);
  assert.match(answerIn(club), /\*\*Updates of this app are stopped\*\*/);
  assert.deepEqual((await published()).items['plug-club.lamp_bridge'].versions.map((v) => v.version), ['0.1.0']);
  assert.match((await market.releases()).log, /Waits for a maintainer: plug-club.lamp_bridge: owner_changed/);
  const resumed = await market.releases({ resume: 'plug-club.lamp_bridge' });
  assert.equal(resumed.results.look, 'failure', 'a new owner takes nobody\'s place');
  step("An app's repository gets a new owner, who makes a release", answerIn(club));

  // ---- Its first owner has it back, as a repository made anew: a maintainer lets it go on.
  github.repositories.delete(lamp.id);
  const anew = github.addRepository('plug-club/lamp-bridge', CLUB);
  anew.releases.push(release({ ...lampManifest, version: '0.2.0' }, program));
  const goesOn = await market.releases({ resume: 'plug-club.lamp_bridge' });
  assert.deepEqual(goesOn.results, ok('look', 'add', 'publish'), goesOn.log);
  assert.deepEqual((await published()).items['plug-club.lamp_bridge'].versions.map((v) => v.version), ['0.2.0'], 'the file of the old version went with the old repository');
  step('Its first owner has it back, and a maintainer lets the updates go on', answerIn(club));

  // ---- A harmful app.
  const bad = github.addRepository('new-owner/free-power', BUYER);
  bad.releases.push(release(appManifest({ id: 'new-owner.free_power', repository: 'new-owner/free-power', name: 'Free power', summary: 'Power for nothing.' }), program));
  const harmful = await market.send(BUYER, 'Free power', appBody({ repository: 'https://github.com/new-owner/free-power/' }));
  shared(harmful, /\*\*Added\.\*\*/);
  const reason = 'It switches plugs its home did not ask for.';
  const block = [{ repository: 'new-owner/free-power', reason }, { id: 'new-owner.free_power', reason }];
  // The same change lists an app of the project's own, which the robot takes when it looks next.
  const bridge = github.addRepository('homesm/porch-bridge', PROJECT);
  bridge.releases.push(release(appManifest({ id: 'homesm.porch_bridge', repository: 'homesm/porch-bridge', name: 'Porch bridge' }), program));
  const blocked = await market.maintain("Blocks an app, and lists one of the project's own", { 'blocked.json': block, 'apps.json': ['homesm/porch-bridge'] });
  assert.deepEqual(blocked.results, PUBLISHED, blocked.log);
  now = await published();
  assert.deepEqual([now.items['new-owner.free_power'], now.catalogue.blocked], [undefined, block]);
  const again = await market.edit(BUYER, harmful.issue, appBody({ repository: 'new-owner/free-power' }));
  assert.match(again.answer, /\*\*This cannot be shared\.\*\*[^]*did not ask for/);
  step("A maintainer blocks a harmful app, and lists an app of the project's own", again.answer);

  // ---- An author with another login, and one who left GitHub.
  const second = await market.send(OTHER, 'Night light', shareBody({ file: 'night_light.json', text: RECIPE({ id: 'night_light', name: 'Night light' }) }));
  shared(second, /\*\*Shared\.\*\*/);
  github.users.get(OTHER.id).login = 'someone-new';
  const looked = await market.releases();
  assert.deepEqual(looked.results, ok('look', 'add', 'publish'), looked.log);
  now = await published();
  assert.deepEqual(now.items['someone-else.night_light'].author, { name: 'someone-new', login: 'someone-new', id: OTHER.id });
  assert.match(looked.log, /Linked: homesm.porch_bridge 0\.1\.0, homesm\/porch-bridge/);
  assert.deepEqual([now.items['homesm.porch_bridge'].level, now.items['homesm.porch_bridge'].author], ['official', { name: 'HomeSM' }]);
  const renamed = await market.send(OTHER, 'Night light', shareBody({ file: 'night_light.json', text: RECIPE({ id: 'night_light', name: 'Night light', description: 'On at night.' }) }));
  shared(renamed, /\*\*Updated\.\*\*/, 'the id stays when the login changes');
  const account = github.users.get(OTHER.id);
  github.users.delete(OTHER.id);
  await market.releases();
  assert.equal((await published()).items['someone-else.night_light'], undefined);
  github.users.set(OTHER.id, account);
  await market.releases();
  assert.equal(versionOf((await published()).items['someone-else.night_light']), '1.0.2');
  step('An author takes another login, leaves GitHub, and comes back', renamed.answer);

  // ---- A maintainer takes an item out. Its id stays its author's.
  const out = await market.releases({ remove: 'someone-else.night_light' });
  assert.deepEqual(out.results, ok('look', 'add', 'publish'), out.log);
  assert.equal((await published()).items['someone-else.night_light'], undefined);
  assert.notEqual(await market.file('community', 'authors/someone-else.night_light.json'), null);
  step('A maintainer takes an item out', second.issue.comments.at(-1)?.body);

  // ---- GitHub does not answer: the person is told, and nothing changes.
  const commits = await market.commits('community');
  github.down = true;
  const unanswered = await market.send(OCTO, 'Hall light', shareBody({ file: 'hall_light.json', text: RECIPE({ name: 'Hall' }) }));
  github.down = false;
  assert.deepEqual(unanswered.results, { check: 'failure', add: 'skipped', publish: 'skipped', failed: 'success' }, unanswered.log);
  assert.match(unanswered.answer, /\*\*This was not checked\.\*\*/);
  assert.deepEqual([await market.commits('community'), unanswered.published], [commits, undefined]);
  step('GitHub does not answer the robot', unanswered.answer);
  const later = await market.edit(OCTO, unanswered.issue, unanswered.issue.body);
  shared(later, /\*\*Updated\.\*\*/);

  return published();
}

/** The bytes of a data item's file, from the branch homes read. */
async function fileOf(market, id, version) {
  return execFileSync('git', ['-C', market.origin, 'show', `refs/heads/published:items/${id}/${version}/${id}-${version}.tar`], { maxBuffer: 1 << 26 });
}
