// A card: how its document is read out of its file, what is refused and in
// which words, what a reviewer is told of it, and that the file, which is a
// stranger's HTML, is published nowhere but inside its item's file.

import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { openItemArchive } from '../lib/archive.mjs';
import { cardText, readCard } from '../lib/card.mjs';
import { codesOf } from '../lib/codes.mjs';
import { readCommunity } from '../lib/community.mjs';
import { readItem } from '../lib/item.mjs';
import { HOMESM_RANGE } from '../lib/policy.mjs';
import { handleForm } from '../lib/robot.mjs';
import { checkSite } from '../lib/site-check.mjs';
import { buildSite } from '../lib/site.mjs';
import { checkSubmission, fencedSummary } from '../lib/submission.mjs';
import { shareBody } from '../local/market.mjs';
import { OCTO, OTHER, after_merge, card, community, contracts, folder, plug, recipe, repository, write } from './market.mjs';

const OPENS = '<script type="application/json" id="card">';
const NOW = 1790000000;
const FILE = 'big_dial.card.html';
const root = repository({ 'items/homesm.plug/plug.device.yaml': plug({ id: 'homesm.own_plug' }) });

const item = (files, id = 'octo-cat.big_dial') => readItem(join(write(folder('items'), Object.fromEntries(Object.entries(files).map(([name, content]) => [`${id}/${name}`, content]))), id), { contracts });
const problemsOf = (more, id) => item({ [FILE]: card(more) }, id).problems.join('\n');

/** Shares `text` by a form, and gives what the robot did and wrote. */
async function share(text, { file = FILE, author = OCTO, shared = community() } = {}) {
  const user = { ...author, type: 'User' };
  const issue = { number: 31, user, body: shareBody({ file, text }), state: 'open', created_at: '2026-01-01T00:00:00Z' };
  const github = { api: async () => ({ status: 200, doc: [] }) };
  const done = await handleForm({ event: { action: 'opened', issue, sender: user }, root, community: readCommunity(shared), blocked: [], contracts, github, repository: 'homesm/homesm-marketplace', now: NOW });
  return { ...done, said: done.answers.get(31) };
}

test('the document is cut out by the two texts it stands between, and keeps its lines', () => {
  assert.equal(cardText(`<p>\n  ${OPENS}{"a": 1}</script><script>x</script>`), `   \n${' '.repeat(2 + OPENS.length)}{"a": 1}`);
  assert.throws(() => cardText('<script id="card" type="application/json">{}</script>'), /it does not say what it is: write <script/);
  assert.throws(() => cardText(`${OPENS}{}`), /has no <\/script> after it/);
  assert.throws(() => cardText(`${OPENS}{}</script>${OPENS}{}</script>`), /it says twice what it is/);
  // The first end is the end, inside a text too, as it is for a browser and for a home.
  assert.throws(() => readCard(`${OPENS}{"name": "</script>"}</script>`), /Unterminated string/);
});

test('a document is read as a home reads it', () => {
  assert.deepEqual(readCard(`${OPENS}{"a": [{"b": 1}, {"b": "a \\" : {"}]}</script>`), { a: [{ b: 1 }, { b: 'a " : {' }] });
  // A key written twice, also when it is written in another way; the place is the file's.
  assert.throws(() => readCard(`<p>\n${OPENS}\n{"id": "a",\n "\\u0069d": "b"}</script>`), { message: 'the key "id" is written twice (4:2)' });
  assert.throws(() => readCard(`${OPENS}{"a": {"b": 1, "c": [], "b": 2}}</script>`), /the key "b" is written twice/);
  assert.deepEqual(readCard(`${OPENS}{"name": "\\ud83d\\ude00"}</script>`), { name: '\u{1f600}' });
  assert.throws(() => readCard(`<p>\n${OPENS}\n{"id": 1,}</script>`), /\(3:\d+\)$/);
});

test("a card's item is one file, named by the id the card gives itself", () => {
  const read = item({ [FILE]: card({ devices: [{ id: 'a', name: 'A', capability: 'onoff' }, { id: 'b', name: 'B', capability: 'temperature_measurement' }, { id: 'c', name: 'C', capability: 'onoff', many: true }], controls: true }) });
  assert.deepEqual(read.problems, []);
  assert.deepEqual([read.kind, read.cards, read.meta.name, read.meta.summary, read.meta.homesm], ['card', ['big_dial'], 'Big dial', 'One temperature on a large dial.', HOMESM_RANGE]);
  assert.deepEqual(read.card, { entry: FILE, card_interface: 1, reads: ['onoff', 'temperature_measurement'], controls: true });
  // Commands are named only when there are some, and a card without devices reads nothing.
  assert.deepEqual(item({ [FILE]: card({ controls: false, devices: undefined }) }).card, { entry: FILE, card_interface: 1, reads: [] });
  assert.match(problemsOf({}, 'octo-cat.dial'), /^\[folder_name\] big_dial\.card\.html: the card's id is big_dial, so its item's is <publisher>\.big_dial$/);
  // Another name and summary for the list, as for a recipe.
  const named = item({ [FILE]: card(), 'item.json': { name: 'Dial', summary: 'Large.' } });
  assert.deepEqual([named.problems, named.meta.name, named.meta.summary], [[], 'Dial', 'Large.']);
  for (const [files, why] of [
    [{ [FILE]: card(), 'b.card.html': card({ id: 'b' }) }, /\[item_kind\] holds 2 cards/],
    [{ [FILE]: card(), 'a.json': recipe() }, /\[item_kind\] holds a\.json, big_dial\.card\.html: an item is either/],
    [{ [FILE]: card(), 'a.device.yaml': plug() }, /\[item_kind\]/],
    [{ 'big_dial.html': card() }, /\[not_an_item_file\] big_dial\.html/],
  ]) assert.match(item(files).problems.join('\n'), why);
});

test('what a schema cannot say of a card is said here, with its place', () => {
  const setting = (more) => ({ settings: [{ id: 'a', name: 'A', type: 'number', default: 5, ...more }] });
  const device = (more) => ({ id: 'a', name: 'A', capability: 'onoff', ...more });
  for (const [more, why] of [
    [{ devices: [device(), device({ capability: 'temperature_measurement' })] }, '/devices/1/id: another one has the id a'],
    [{ devices: [device({ capability: 'time_travel' })] }, '/devices/0/capability: unknown capability time_travel'],
    [{ settings: [...setting().settings, ...setting().settings] }, '/settings/1/id: another one has the id a'],
    [setting({ min: 5, max: 5 }), '/settings/0/max: must be above min'],
    [setting({ min: 6 }), '/settings/0/default: must lie between min and max'],
    [setting({ max: 4 }), '/settings/0/default: must lie between min and max'],
    [setting({ type: 'choice', default: 'b', choices: [{ id: 'a', name: 'A' }] }), '/settings/0/default: must be the id of one of its choices'],
    [setting({ type: 'choice', default: 'a', choices: [{ id: 'a', name: 'A' }, { id: 'a', name: 'B' }] }), '/settings/0/choices/1/id: another one has the id a'],
    [{ name: 'Big\u0007dial' }, '/name: holds a control character; it must be text on one line'],
    // What the schema refuses is said in words, and once.
    [{ name: 'Big dial ' }, '/name must be text on one line, with no space at its ends'],
    [{ id: 'Dial' }, '/id must be small letters, digits and _, with a letter first, and not too long'],
    [{ interface: 2 }, '/interface must be 1'],
    [setting({ type: 'colour', default: 'red' }), '/settings/0/default must be a colour: # and six digits or small letters from a to f, such as #1769b5'],
  ]) assert.equal(problemsOf(more), `[schema] ${FILE}: ${why}`);
  assert.match(problemsOf({ name: 'Dial \ud800' }), /^\[schema\] big_dial\.card\.html: \/name holds half of a character/);
  assert.equal(problemsOf({ name: 'Dial \u{1f4a1}' }), '');
  assert.equal(problemsOf(setting({ min: 0, max: 5 })), '');
  assert.equal(problemsOf(setting({ min: -1, default: 0 })), '');
});

test("a card's texts are held to the words of a label, and its other names to plain letters", () => {
  const choice = (name) => ({ settings: [{ id: 'a', name: 'A', type: 'choice', default: 'b', choices: [{ id: 'b', name }] }] });
  for (const [more, code, why] of [
    [{ name: 'Official dial' }, 'reserved_word', /the card's name holds "Official"/],
    [{ summary: 'Tested by HomeSM.' }, 'reserved_word', /the card's summary holds/],
    [{ name: 'Big di\u0430l' }, 'lookalike', /the card's name/],
    [{ devices: [{ id: 'a', name: 'L\u0430mp', capability: 'onoff' }] }, 'lookalike', /\/devices\/0\/name /],
    [choice('R\u200bound'), 'lookalike', /\/settings\/0\/choices\/0\/name /],
  ]) {
    const { problems } = item({ [FILE]: card(more) });
    assert.deepEqual(codesOf(problems), [code], problems.join('\n'));
    assert.match(problems.join('\n'), why);
  }
  // The project's own card says what it is.
  assert.equal(problemsOf({ name: 'Official dial' }, 'homesm.big_dial'), '');
});

test('a card comes by the form, and its next version too', async () => {
  const done = await share(card());
  assert.deepEqual([done.result, done.close, [...done.files.keys()]], ['added', [31], [`items/octo-cat.big_dial/${FILE}`, 'authors/octo-cat.big_dial.json']]);
  assert.equal(String(done.files.get(`items/octo-cat.big_dial/${FILE}`)), card());
  const shared = community({ [`octo-cat.big_dial/${FILE}`]: card() });
  assert.equal((await share(card({ name: 'Bigger dial' }), { shared })).result, 'updated');
  // An id that another item holds is that item's.
  const other = await share(card(), { shared, author: OTHER });
  assert.deepEqual([other.result, other.files.size], ['refused', 0]);
  assert.match(other.said, /Another item has this id/);
});

test('a refused card is told where and in plain words, with the line of the file', async () => {
  const refused = async (text, why) => {
    const { result, files, said } = await share(text);
    assert.deepEqual([result, files.size], ['refused', 0], said);
    assert.match(said, why);
    return said;
  };
  await refused(card({ devices: [{ id: 'a', name: 'A', capability: 'time_travel' }] }), /- Line 16: devices > 0 > capability: unknown capability time_travel/);
  // The word is said once, though the item's own summary is made from the card's.
  const said = await refused(card({ summary: 'Tested by HomeSM.' }), /- Line 8: the card's summary holds "Tested"/);
  assert.equal(said.match(/^- /gm).length, 1, said);
  await refused('<p>A page</p>', /it does not say what it is: write <script type="application\/json" id="card">/);
  await refused(card().replace('"format": 1,', '"format": 1, "format": 1,'), /- Line 4, column 16: .*the key "format" is written twice/);
  await refused(card({ page: `<!--${'x'.repeat(61 * 1024)}-->` }), /60 KiB/);
});

const EVIL = '<img src=x onerror=alert(1)><script>steal()</scr';

test('the summary says what a card is given and does, and every text of it is quoted', () => {
  const check = (files) => checkSubmission({ base: root, submission: after_merge(root, files), published: undefined, author: OCTO, commit: '0123456789abcdef0123456789abcdef01234567', contracts, authors: new Map() });
  const { problems, summary } = check({ [`items/octo-cat.big_dial/${FILE}`]: card({ name: EVIL, devices: [{ id: 'a', name: '```\n'.trim(), capability: 'onoff', many: true }], controls: true, page: '<script>secret_of_the_page()</script>' }) });
  assert.deepEqual(problems, []);
  for (const line of [
    '- Kind: a card',
    `  - A home lists it as ${JSON.stringify(EVIL)}, explained as "One temperature on a large dial."`,
    '  - Devices the person gives it: "```" (several, each with the capability "onoff")',
    '  - Commands: it sends commands to those devices',
    '  - Runs in a sandbox in the browser, where it loads nothing and sends nothing',
  ]) assert.ok(summary.includes(`${line}\n`), `${line}\n--- in ---\n${summary}`);
  // Nothing of its page is printed, and what is printed of its document stands in the block of plain text.
  assert.ok(!summary.includes('secret_of_the_page'), summary);
  const page = fencedSummary(summary).split('\n');
  assert.ok(page[2].startsWith('````') && !page.slice(0, 2).join('').includes('<'));
  assert.match(check({ [`items/octo-cat.big_dial/${FILE}`]: card({ devices: undefined }) }).summary, /Devices the person gives it: none\n {2}- Commands: none, and a home takes none from it/);
});

test("a card's file is published only inside its item's file, and its texts only as JSON", async () => {
  const file = card({ name: EVIL, page: '<script>secret_of_the_page()</script>' });
  const out = join(folder('built'), 'site');
  const built = buildSite({ root, community: community({ [`octo-cat.big_dial/${FILE}`]: file }), contracts, out, base: 'https://catalog.brand.test', issued: NOW });
  assert.deepEqual([built.problems, built.leftOut], [[], []]);
  assert.deepEqual(checkSite({ contracts, site: out, base: 'https://catalog.brand.test' }).problems, []);
  const places = readdirSync(out, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => e.name).sort();
  assert.deepEqual(places, ['catalogue.json', 'homesm.plug-1.0.0.tar', 'octo-cat.big_dial-1.0.0.tar', 'record.json']);
  for (const name of ['catalogue.json', 'record.json']) assert.ok(!readFileSync(join(out, name), 'utf8').includes('secret_of_the_page'), name);

  const { manifest } = JSON.parse(readFileSync(join(out, 'catalogue.json'), 'utf8')).items.find((i) => i.manifest.id === 'octo-cat.big_dial');
  assert.deepEqual([manifest.item, manifest.name, manifest.version, manifest.card], ['card', EVIL, '1.0.0', { entry: FILE, card_interface: 1, reads: ['temperature_measurement'] }]);
  const opened = openItemArchive(readFileSync(join(out, 'items/octo-cat.big_dial/1.0.0/octo-cat.big_dial-1.0.0.tar')));
  assert.deepEqual([opened.problem, [...opened.files.keys()], String(opened.files.get(FILE))], [null, [FILE], file]);
  assert.ok(!existsSync(join(out, 'items/octo-cat.big_dial', FILE)));

  // The robot's answer to a refused card: outside its block of plain text stands nothing of the card's.
  const { said } = await share(card({ name: `${EVIL} HomeSM`, page: '<script>secret_of_the_page()</script>' }));
  assert.ok(!said.includes('secret_of_the_page') && !/<img|<script/.test(said.replace(/^(`{3,})text\n[^]*?\n\1$/gm, '')), said);
});
