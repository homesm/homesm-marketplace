// What the robot decides about a form and about a release (lib/robot.mjs),
// what it answers (lib/answer.mjs), and how its decision reaches the branch
// community (tools/publish-community.sh). The whole way, with the workflows
// and a stand-in for GitHub, is in whole.test.mjs.

import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { ANSWERS, MARK, plainBlock, problemLines } from '../lib/answer.mjs';
import { COMMUNITY_PLACE, readCommunity } from '../lib/community.mjs';
import { repoRoot } from '../lib/contracts.mjs';
import { APPS_A_RUN, handleForm, handleReleases } from '../lib/robot.mjs';
import { appManifest, release, programs } from '../local/app.mjs';
import { appBody, shareBody } from '../local/market.mjs';
import { findBash } from '../local/workflow.mjs';
import { OCTO, OTHER, community, contracts, folder, plug, recipe, repository, write } from './market.mjs';

const NOW = 1790000000;
const root = repository({ 'items/homesm.motion_light/motion-light.json': recipe({ id: 'motion_light' }) });
const text = (doc) => (typeof doc === 'string' ? doc : `${JSON.stringify(doc, null, 2)}\n`);
const user = (account, type = 'User') => ({ ...account, type });

/** GitHub as far as the robot asks it: answers by path, and a release's files by repository. */
function github({ issues = [], repositories = {}, answers = {} } = {}) {
  const asked = [];
  return {
    asked,
    api: async (path) => {
      asked.push(path);
      if (path in answers) return answers[path];
      if (path.startsWith('/repos/homesm/homesm-marketplace/issues?creator=')) return { status: 200, doc: issues };
      const found = Object.entries(repositories).find(([name, r]) => path.toLowerCase() === `/repos/${name}` || path === `/repositories/${r.id}`);
      if (!found) return { status: 404, doc: null };
      const [name, { id, owner, type = 'User', hidden = false }] = found;
      return { status: 200, doc: { id, full_name: name, private: hidden, owner: user(owner, type) } };
    },
    download: async (path) => {
      const [, owner, name] = path.split('/');
      const bytes = repositories[`${owner}/${name}`.toLowerCase()]?.release?.files[path.split('/').at(-1)];
      return bytes ? { status: 200, bytes } : { status: 404, bytes: null };
    },
  };
}
const send = (body, { author = OCTO, sender = author, shared = community(), at = github(), blocked = [], issue = {} } = {}) =>
  handleForm({
    event: { action: 'opened', sender: user(sender), issue: { number: 31, title: 'x', body, state: 'open', user: user(author), ...issue } },
    root,
    community: readCommunity(shared),
    blocked,
    contracts,
    github: at,
    repository: 'homesm/homesm-marketplace',
    now: NOW,
  });
const share = (file, doc, options) => send(shareBody({ file, text: text(doc) }), options);
const said = (done) => done.answers.get(31);

test('a form that passes becomes the item, with the exact bytes and who shared it', async () => {
  const done = await share('hall_light.json', recipe());
  assert.deepEqual([done.result, [...done.files.keys()], done.close], ['added', ['items/octo-cat.hall_light/hall_light.json', 'authors/octo-cat.hall_light.json'], [31]]);
  assert.equal(done.files.get('items/octo-cat.hall_light/hall_light.json').toString(), text(recipe()));
  assert.deepEqual(JSON.parse(done.files.get('authors/octo-cat.hall_light.json')), { id: OCTO.id, login: 'Octo-Cat', issue: 31 });
  // The id in the file names it, also when the app or the person gave the file another name.
  const other = await share('my plug (2).device.yaml', plug());
  assert.deepEqual([...other.files.keys()], ['items/octo-cat.shelly_plug_s/shelly.plug_s.device.yaml', 'authors/octo-cat.shelly_plug_s.json']);
  // Everything the robot writes has a place on the branch, and reads back.
  const written = write(folder('written'), Object.fromEntries([...done.files, ...other.files]));
  assert.ok([...done.files.keys(), ...other.files.keys()].every((place) => COMMUNITY_PLACE.test(place)));
  assert.deepEqual([readCommunity(written).problems, readCommunity(written).items.length], [[], 2]);
});

test('a new version comes from the same account, whatever its login is, and from no other', async () => {
  const shared = community({ 'octo-cat.hall_light/hall_light.json': text(recipe()) });
  const changed = recipe({ description: 'Another sentence.' });
  assert.equal((await share('hall_light.json', recipe(), { shared })).result, 'unchanged');
  assert.equal((await share('hall_light.json', recipe(), { shared })).files.size, 0);
  assert.equal((await share('hall_light.json', changed, { shared })).result, 'updated');
  // The account took another login: the item it has is the one that changes.
  const renamed = await share('hall_light.json', changed, { shared, author: { id: OCTO.id, login: 'octo-kitten' } });
  assert.deepEqual([renamed.result, [...renamed.files.keys()][0]], ['updated', 'items/octo-cat.hall_light/hall_light.json']);
  // Another account took the login that was given up: the id stays the first one's.
  const heir = await share('hall_light.json', changed, { shared, author: { id: 77, login: 'octo-cat' } });
  assert.deepEqual([heir.result, heir.files.size], ['refused', 0]);
  assert.match(said(heir), /belongs to another account|author is the account 583231/);
  // The id stays its author's after the item left, too.
  const left = write(folder('left'), { 'authors/octo-cat.hall_light.json': { ...OCTO, issue: 3 } });
  assert.equal((await share('hall_light.json', recipe(), { shared: left, author: { id: 77, login: 'octo-cat' } })).result, 'refused');
  assert.equal((await share('hall_light.json', recipe(), { shared: left })).result, 'added');
});

test('what a form is refused for is said with its line, and in no words of its author that format anything', async () => {
  const refused = async (done, why) => {
    const { result, files, close } = await done;
    assert.deepEqual([result, files.size, close], ['refused', 0, []]);
    assert.match(said(await done), why);
  };
  await refused(share('a.device.yaml', plug({ connection: 'http: {base: "http://10.0.0.5"}' })), /- Line 11, connection > http > base: The address is written out\./);
  await refused(share('a.device.yaml', 'format: 1\nformat: 1\n'), /- Line 2, column \d+: the file cannot be read: /);
  await refused(share('motion_light.json', recipe({ id: 'motion_light' })), /Another item has this id/);
  await refused(share('a.txt', 'x'), /The file's name ends in \.device\.yaml for a device description, in \.json for a recipe, in \.card\.html for a card, or in \.page\.json for a page\./);
  await refused(share('9.json', recipe({ id: '9' })), /The id does not make a name/);
  await refused(share('hall_light.json', recipe({ name: 'HomeSM light' })), /"HomeSM"/);
  await refused(share('hall_light.json', recipe({ name: 'Hall light \ud800' })), /holds half of a character/);
  await refused(send(shareBody({ file: 'a.json', text: '' })), /The text of the file is missing/);
  await refused(send(shareBody({ file: 'a.json', text: text(recipe()), licence: false })), /tick the box/);
  await refused(share('hall_light.json', recipe(), { blocked: [{ id: 'octo-cat.hall_light', reason: 'Switches the wrong light.' }] }), /blocked in the Marketplace[^]*Switches the wrong light\./);
  // Whatever an author wrote stands in one block of plain text.
  const nasty = recipe({ name: 'Official ```\n@octo-cat [x](https://evil.example) <img src=x>' });
  const done = await share('hall_light.json', nasty);
  const outside = said(done).replace(/^(`{3,})text\n[^]*?\n\1$/gm, '');
  assert.ok(said(done).startsWith(MARK) && !/evil|octo-cat|<img/.test(outside), said(done));
});

test('the answers', () => {
  assert.equal(plainBlock(['a ``` b', 'c\nd\u202e']), '````text\na ``` b\nc d \n````');
  const lines = new Map([['/a', 3], ['/a/b', 4]]);
  assert.deepEqual(problemLines(['[port_not_allowed] items/x: f.json: /a/b/c: is 99999', '[strange] items/x: f.json: /a: is odd', '[strange] nothing of a place'], { lines, shown: ['items/x: ', 'f.json: '] }), [
    '- Line 4, a > b > c: The port must be a number up to 65535, or one setting that is no password.',
    '- Line 3: a: is odd',
    '- Nothing of a place',
  ]);
  // Forty problems are too many to read.
  assert.match(ANSWERS.refused({ lines: Array.from({ length: 40 }, (_, i) => `- ${i}`) }), /- 29\n… and 10 more/);
  for (const [name, make] of Object.entries(ANSWERS)) assert.ok(make({ lines: ['- x'], name: 'x', id: 'x', reason: 'x', open: 3, today: 10 }).startsWith(`${MARK}\n`), name);
});

test('the robot leaves alone what is not for it, and holds back a flood', async () => {
  const ignored = async (done) => assert.deepEqual([(await done).result, (await done).answers.size], ['ignored', 0]);
  await ignored(send('It does not work'));
  await ignored(share('hall_light.json', recipe(), { sender: OTHER }));
  await ignored(share('hall_light.json', recipe(), { author: { id: 41898282, login: 'some-app[bot]' } }));
  await ignored(share('hall_light.json', recipe(), { issue: { pull_request: {} } }));
  const body = appBody({ repository: 'a/b' });
  const theirs = (count, more) => Array.from({ length: count }, () => ({ user: user(OCTO), body, state: 'open', created_at: '2020-01-01T00:00:00Z', ...more }));
  const at = (issues) => share('hall_light.json', recipe(), { at: github({ issues }) });
  assert.equal((await at(theirs(3))).result, 'added');
  assert.match(said(await at(theirs(4))), /more than 3 forms open/);
  const today = { state: 'closed', created_at: new Date((NOW - 3600) * 1000).toISOString() };
  assert.equal((await at(theirs(10, today))).result, 'added');
  assert.match(said(await at(theirs(11, today))), /more than 10 forms in 24 hours/);
  // Questions, pull requests and other people's forms do not count.
  assert.equal((await at([...theirs(9, { body: 'A question' }), ...theirs(9, { pull_request: {} }), ...theirs(9, { user: user(OTHER) })])).result, 'added');
  // No account fills the Marketplace.
  const full = community(Object.fromEntries(Array.from({ length: 100 }, (_, i) => [`octo-cat.item_${i}/item_${i}.json`, '{}'])));
  assert.match(said(await share('hall_light.json', recipe(), { shared: full })), /You have 100 items in the Marketplace, which is the most/);
});

const DESK = 'octo-cat/desk-plug';
const desk = ({ version = '0.1.0', id = 'octo-cat.desk_plug', ...more } = {}) => release(appManifest({ id, repository: DESK, name: 'Desk plug', version, more }), programs());
const repo = (more) => ({ id: 7000001, owner: OCTO, release: desk(), ...more });
const linkForm = (options, repositories) => send(appBody({ repository: `https://github.com/${DESK}` }), { at: github({ repositories, ...options?.github }), ...options });

test('an app is linked by the account its repository belongs to', async () => {
  const done = await linkForm({}, { [DESK]: repo() });
  assert.deepEqual([done.result, [...done.files.keys()]], ['added', ['apps/octo-cat.desk_plug.json']]);
  const app = JSON.parse(done.files.get('apps/octo-cat.desk_plug.json'));
  assert.deepEqual([app.repository, app.owner, app.sender, app.versions.map((v) => v.version)], [{ name: DESK, id: 7000001, owner: OCTO.id }, OCTO, OCTO, ['0.1.0']]);
  assert.deepEqual(readCommunity(write(folder('app'), Object.fromEntries(done.files))).problems, []);
  assert.match(said(done), /\*\*Added\.\*\* Your app is in the Marketplace in a few minutes\./);
  const refused = async (why, options, repositories = { [DESK]: repo() }) => {
    const no = await linkForm(options, repositories);
    assert.deepEqual([no.result, no.files.size], ['refused', 0]);
    assert.match(said(no), why);
  };
  await refused(/There is no such public repository/, {}, {});
  await refused(/There is no such public repository/, {}, { [DESK]: repo({ hidden: true }) });
  await refused(/The repository belongs to Octo-Cat\. That account sends this form\./, { author: OTHER });
  // An organisation's repository: from anyone, and the app is the organisation's.
  const club = await linkForm({ author: OTHER }, { [DESK]: repo({ type: 'Organization' }) });
  const { owner, sender } = JSON.parse(club.files.get('apps/octo-cat.desk_plug.json'));
  assert.deepEqual([club.result, owner, sender], ['added', OCTO, OTHER]);
  // An owner whose login holds a word of HomeSM's, an id that is taken, a blocked repository or id.
  await refused(/holds "homesm"/, { author: { id: 9, login: 'homesm-fans' } }, { [DESK]: repo({ owner: { id: 9, login: 'homesm-fans' } }) });
  await refused(/You shared a file with the id octo-cat\.desk_plug/, { shared: community({ 'octo-cat.desk_plug/desk_plug.json': recipe({ id: 'desk_plug' }) }) });
  for (const blocked of [{ repository: DESK, reason: 'Harmful.' }, { id: 'octo-cat.desk_plug', reason: 'Harmful.' }]) await refused(/blocked in the Marketplace[^]*Harmful\./, { blocked: [blocked] });
  // The other repository of the same owner cannot take an app's place.
  const linked = write(folder('linked'), Object.fromEntries(done.files));
  await refused(/is in the Marketplace from another repository, octo-cat\/desk-plug/, { shared: linked }, { [DESK]: repo({ id: 7000002 }) });
});

test('the releases: a new one is taken, and what is not right stops', async () => {
  const link = await linkForm({}, { [DESK]: repo() });
  const base = JSON.parse(link.files.get('apps/octo-cat.desk_plug.json'));
  const accounts = { [`/user/${OCTO.id}`]: { status: 200, doc: user(OCTO) } };
  const look = async (repositories, { app = {}, ...options } = {}) => {
    const shared = write(folder('releases'), { 'apps/octo-cat.desk_plug.json': { ...base, ...app } });
    const at = github({ repositories, answers: { ...accounts, ...options.answers } });
    const done = await handleReleases({ community: readCommunity(shared), blocked: options.blocked ?? [], contracts, github: at, now: NOW, resume: options.resume, remove: options.remove });
    const file = done.files.get('apps/octo-cat.desk_plug.json');
    if (file) assert.deepEqual(readCommunity(write(folder('read'), Object.fromEntries(done.files))).problems, []);
    return { ...done, app: file && JSON.parse(file), asked: at.asked, text: done.answers.get(31) };
  };
  // Nothing new: only the account is asked about.
  const same = await look({ [DESK]: repo() });
  assert.deepEqual([same.result, same.asked], ['unchanged', [`/user/${OCTO.id}`]]);
  const newer = await look({ [DESK]: repo({ release: desk({ version: '0.2.0' }) }) });
  assert.deepEqual([newer.result, newer.app.versions.map((v) => v.version), newer.text], ['changed', ['0.1.0', '0.2.0'], undefined]);
  // At most twenty versions, the newest.
  const many = Array.from({ length: 20 }, (_, i) => ({ ...base.versions[0], version: `0.0.${i}`, manifest: { ...base.versions[0].manifest, version: `0.0.${i}` } }));
  assert.deepEqual((await look({ [DESK]: repo() }, { app: { versions: many } })).app.versions.map((v) => v.version).slice(-2), ['0.0.19', '0.1.0']);
  assert.equal((await look({ [DESK]: repo() }, { app: { versions: many } })).app.versions.length, 20);

  // Another file under a version that was published, and a version that is older: refused, and said once.
  const changed = await look({ [DESK]: repo({ release: desk({ summary: 'Another.' }) }) });
  assert.deepEqual([changed.app.versions, changed.app.refused.codes], [base.versions, ['version_replaced']]);
  assert.match(changed.text, /Version 0\.1\.0 was published before, and its file is another one now/);
  const again = await look({ [DESK]: repo({ release: desk({ summary: 'Another.' }) }) }, { app: { refused: changed.app.refused } });
  assert.deepEqual([again.result, again.answers.size], ['unchanged', 0]);
  assert.match((await look({ [DESK]: repo({ release: desk({ version: '0.0.9' }) }) })).text, /The newest release is 0\.0\.9; 0\.1\.0 is in the Marketplace already/);

  // The numbers of the repository changed: nothing more is taken until a maintainer says so.
  const next = desk({ version: '0.2.0' });
  const sold = await look({ [DESK]: repo({ owner: OTHER, release: next }) });
  assert.deepEqual([sold.app.paused, sold.app.versions.length, sold.app.owner], [{ code: 'owner_changed', since: NOW }, 1, OCTO]);
  const anew = await look({ [DESK]: repo({ id: 7000009, release: next }) });
  assert.equal(anew.app.paused.code, 'repository_changed');
  const waiting = await look({ [DESK]: repo({ id: 7000009, release: next }) }, { app: { paused: anew.app.paused } });
  assert.deepEqual([waiting.result, waiting.answers.size], ['unchanged', 0]);
  assert.match(waiting.log.join('\n'), /Waits for a maintainer: octo-cat\.desk_plug: repository_changed/);
  const resumed = await look({ [DESK]: repo({ id: 7000009, release: next }) }, { app: { paused: anew.app.paused }, resume: 'octo-cat.desk_plug' });
  // The files of the old versions went with the old repository.
  assert.deepEqual([resumed.app.paused, resumed.app.repository.id, resumed.app.versions.map((v) => v.version)], [undefined, 7000009, ['0.2.0']]);
  const empty = await look({ [DESK]: repo({ id: 7000009 }) }, { app: { paused: anew.app.paused }, resume: 'octo-cat.desk_plug' });
  assert.equal(empty.result, 'failed');
  assert.match(empty.log[0], /has no new release in its new repository.* higher than 0\.1\.0/);
  assert.equal((await look({ [DESK]: repo({ owner: OTHER, release: next }) }, { app: { paused: sold.app.paused }, resume: 'octo-cat.desk_plug' })).result, 'failed');
  assert.equal((await look({ [DESK]: repo() }, { resume: 'octo-cat.desk_plug' })).result, 'failed');

  // Gone, and back.
  const gone = await look({});
  assert.equal(gone.app.paused.code, 'repository_gone');
  const back = await look({ [DESK]: repo() }, { app: { paused: gone.app.paused } });
  assert.deepEqual([back.app.paused, back.result], [undefined, 'changed']);
  // No release at the moment is not a repository that is gone.
  assert.equal((await look({ [DESK]: repo({ release: undefined }) })).result, 'unchanged');

  // The owner took another login: the link follows, and the id stays.
  const renamed = await look({ 'octo-kitten/desk-plug': repo({ owner: { id: OCTO.id, login: 'octo-kitten' }, release: next }) }, { answers: { [`/user/${OCTO.id}`]: { status: 200, doc: user({ id: OCTO.id, login: 'octo-kitten' }) } } });
  assert.deepEqual([renamed.app.repository.name, renamed.app.owner.login, renamed.app.id, renamed.app.versions.length], ['octo-kitten/desk-plug', 'octo-kitten', 'octo-cat.desk_plug', 2]);

  // A blocked app is not looked at; a removed one is marked, and its id stays taken.
  assert.equal((await look({ [DESK]: repo({ release: next }) }, { blocked: [{ repository: DESK, reason: 'x' }] })).result, 'unchanged');
  const removed = await look({ [DESK]: repo({ release: next }) }, { remove: 'octo-cat.desk_plug' });
  assert.deepEqual([removed.app.removed, removed.app.versions.length], [true, 1]);
  assert.match(removed.text, /Taken out of the Marketplace/);
  assert.equal((await look({ [DESK]: repo() }, { remove: 'octo-cat.other' })).result, 'failed');
  // GitHub does not answer for one: the run goes on.
  const silent = github({ answers: accounts });
  silent.download = async () => {
    throw new Error('no answer');
  };
  const shared = readCommunity(write(folder('silent'), { 'apps/octo-cat.desk_plug.json': base }));
  assert.match((await handleReleases({ community: shared, blocked: [], contracts, github: silent, now: NOW })).log.join('\n'), /Not looked at: octo-cat\.desk_plug: no answer/);
});

test("the project's own apps are linked by the list on the branch main, and by nobody's form", async () => {
  const NAME = 'homesm/porch-bridge';
  const ORG = { id: 900004, login: 'homesm' };
  const bridge = ({ version = '0.1.0', id = 'homesm.porch_bridge' } = {}) => release(appManifest({ id, repository: NAME, name: 'HomeSM Porch bridge', version }), programs());
  const at = (more) => github({ repositories: { [NAME]: { id: 7000004, owner: ORG, type: 'Organization', release: bridge(), ...more } }, answers: { [`/user/${ORG.id}`]: { status: 200, doc: user(ORG, 'Organization') } } });
  const look = (shared, here, options) => handleReleases({ community: readCommunity(shared), blocked: [], contracts, github: here, now: NOW, ownApps: [NAME], ...options });
  const first = await look(undefined, at());
  assert.deepEqual([first.result, [...first.files.keys()], first.answers.size, first.log], ['changed', ['apps/homesm.porch_bridge.json'], 0, [`Linked: homesm.porch_bridge 0.1.0, ${NAME}`]]);
  const shared = write(folder('own'), Object.fromEntries(first.files));
  assert.deepEqual([readCommunity(shared).problems, [...readCommunity(shared).apps.keys()]], [[], ['homesm.porch_bridge']]);
  // From then on its releases are taken as everyone's, and a refusal is in the log alone.
  assert.equal((await look(shared, at())).result, 'unchanged');
  const next = await look(shared, at({ release: bridge({ version: '0.2.0' }) }));
  assert.deepEqual([JSON.parse(next.files.get('apps/homesm.porch_bridge.json')).versions.map((v) => v.version), next.answers.size], [['0.1.0', '0.2.0'], 0]);
  const older = await look(shared, at({ release: bridge({ version: '0.0.9' }) }));
  assert.deepEqual([older.answers.size, older.log], [0, ['Refused: homesm.porch_bridge: version_older']]);
  // What cannot be linked is said in the log, and is tried again in the next run.
  const not = async (why, here, options) => {
    const done = await look(undefined, here, options);
    assert.deepEqual([done.result, done.files.size], ['unchanged', 0]);
    assert.match(done.log.join('\n'), why);
  };
  await not(/Not linked: homesm\/porch-bridge: there is no such public repository/, github());
  await not(/Not linked: homesm\/porch-bridge: \[no_release\]/, at({ release: undefined }));
  await not(/Not linked: homesm\/porch-bridge: \[id_owner\]/, at({ release: bridge({ id: 'octo-cat.porch_bridge' }) }));
  await not(/Not linked: homesm\/porch-bridge: its id is blocked/, at(), { blocked: [{ id: 'homesm.porch_bridge', reason: 'x' }] });
  // No form reaches one, before it is linked or after.
  for (const there of [undefined, shared]) {
    const form = await send(appBody({ repository: NAME }), { at: at({ release: bridge({ version: '0.2.0' }) }), ...(there && { shared: there }) });
    assert.deepEqual([form.result, form.files.size], ['refused', 0]);
    assert.match(said(form), /The owner's name holds "homesm"/);
  }
});

test('more apps than one run asks about have their turn', async () => {
  const count = APPS_A_RUN + 50;
  const base = JSON.parse((await linkForm({}, { [DESK]: repo() })).files.get('apps/octo-cat.desk_plug.json'));
  const apps = new Map(Array.from({ length: count }, (_, i) => [`octo-cat.app_${i}`, { ...base, id: `octo-cat.app_${i}`, repository: { ...base.repository, name: `octo-cat/app-${i}` } }]));
  const looked = new Set();
  const at = github();
  at.download = async (path) => {
    looked.add(path.split('/')[2]);
    throw new Error('no answer');
  };
  const run = (now) => handleReleases({ community: { items: [], authors: new Map(), apps, problems: [] }, blocked: [], contracts, github: at, now });
  await run(0);
  assert.equal(looked.size, APPS_A_RUN);
  await run(6 * 3600);
  assert.equal(looked.size, count);
});

const bash = findBash();
const skip = spawnSync('git', ['--version'], { stdio: 'ignore' }).status !== 0 || spawnSync(bash, ['--version'], { stdio: 'ignore' }).status !== 0 ? 'git and bash are needed' : false;
test('the script that writes to the branch takes its places and nothing else', { skip }, () => {
  const posix = (path) => path.replaceAll('\\', '/');
  const origin = folder('origin');
  spawnSync('git', ['init', '--quiet', '--bare', '--initial-branch=main', origin]);
  const publish = (files, more = {}) => {
    const given = write(folder('given'), { edit: '', remove: '', ...Object.fromEntries(Object.entries(files).map(([place, content]) => [`files/${place}`, content])), ...more.lists });
    more.edit?.(given);
    const done = spawnSync(bash, [posix(join(repoRoot, 'tools', 'publish-community.sh')), posix(given), posix(origin)], { encoding: 'utf8' });
    return { status: done.status, out: done.stdout + done.stderr };
  };
  const count = () => spawnSync('git', ['-C', origin, 'rev-list', '--count', 'community'], { encoding: 'utf8' }).stdout.trim();
  const listed = () => spawnSync('git', ['-C', origin, 'ls-tree', '-r', '--name-only', 'community'], { encoding: 'utf8' }).stdout.trim().split('\n');
  const author = (id = OCTO.id) => ({ id, login: 'Octo-Cat', issue: 1 });
  const first = publish({ 'items/octo-cat.a/a.json': '{}', 'authors/octo-cat.a.json': author() });
  assert.equal(first.status, 0, first.out);
  assert.deepEqual(listed(), ['authors/octo-cat.a.json', 'items/octo-cat.a/a.json']);
  // An item's folder is replaced whole; the same again makes no commit.
  assert.equal(publish({ 'items/octo-cat.a/b.json': '{}', 'authors/octo-cat.a.json': author() }).status, 0);
  assert.deepEqual([listed(), count()], [['authors/octo-cat.a.json', 'items/octo-cat.a/b.json'], '2']);
  assert.match(publish({ 'items/octo-cat.a/b.json': '{}', 'authors/octo-cat.a.json': author() }).out, /already holds this/);
  // Places of the branch only, no link, and nobody's id for another account.
  for (const place of ['.github/workflows/x.yml', 'README.md', 'items/octo-cat.a/sub/b.json', 'items/octo-cat.a/.gitattributes', 'apps/x.json', 'authors/octo-cat.a.txt', 'items/octo-cat.a/a b.json']) {
    const no = publish({ [place]: 'x' });
    assert.equal(no.status, 1, place);
    assert.match(no.out, /a place that is not one of the branch was given/, place);
  }
  assert.match(publish({ 'items/octo-cat.a/b.json': '[]', 'authors/octo-cat.a.json': author(OTHER.id) }).out, /belongs to another account; nothing is written/);
  assert.match(publish({}, { lists: { remove: '../..\n' } }).out, /is not an item's id/);
  if (process.platform !== 'win32') {
    assert.match(publish({ 'authors/octo-cat.a.json': author() }, { edit: (given) => symlinkSync('/etc/passwd', join(given, 'files', 'authors', 'octo-cat.b.json')) }).out, /a link or another thing/);
  }
  assert.equal(count(), '2');
  // An item leaves, and who shared it stays.
  assert.equal(publish({}, { lists: { remove: 'octo-cat.a\n' } }).status, 0);
  assert.deepEqual(listed(), ['authors/octo-cat.a.json']);
  // A repository that does not answer is not one without the branch.
  const away = spawnSync(bash, [posix(join(repoRoot, 'tools', 'publish-community.sh')), posix(write(folder('given'), { edit: '', remove: 'octo-cat.a\n' })), posix(join(folder('away'), 'none.git'))], { encoding: 'utf8' });
  assert.equal(away.status, 1);
  assert.match(away.stderr, /could not be asked/);
  assert.ok(!existsSync(join(origin, 'refs', 'heads', 'main')) && readFileSync(join(origin, 'HEAD'), 'utf8').includes('main'));
});
