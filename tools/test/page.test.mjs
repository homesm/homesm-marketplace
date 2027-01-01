// A page of the home screen: what is refused and in which words, what a
// reviewer is told of it, and how it comes by the form and is published.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { openItemArchive } from '../lib/archive.mjs';
import { codesOf } from '../lib/codes.mjs';
import { readCommunity } from '../lib/community.mjs';
import { readItem } from '../lib/item.mjs';
import { HOMESM_RANGE } from '../lib/policy.mjs';
import { handleForm } from '../lib/robot.mjs';
import { checkSite } from '../lib/site-check.mjs';
import { buildSite } from '../lib/site.mjs';
import { checkSubmission } from '../lib/submission.mjs';
import { shareBody } from '../local/market.mjs';
import { OCTO, OTHER, after_merge, card, community, contracts, folder, page, plug, recipe, repository, write } from './market.mjs';

const NOW = 1790000000;
const FILE = 'garden.page.json';
const root = repository({ 'items/homesm.plug/plug.device.yaml': plug({ id: 'homesm.own_plug' }) });
const text = (doc) => `${JSON.stringify(doc, null, 2)}\n`;

const item = (files, id = 'octo-cat.garden') => readItem(join(write(folder('items'), Object.fromEntries(Object.entries(files).map(([name, content]) => [`${id}/${name}`, content]))), id), { contracts });
const problemsOf = (more, id) => item({ [FILE]: page(more) }, id).problems.join('\n');

/** Shares `doc` by a form, and gives what the robot did and wrote. */
async function share(doc, { file = FILE, author = OCTO, shared = community() } = {}) {
  const user = { ...author, type: 'User' };
  const issue = { number: 31, user, body: shareBody({ file, text: text(doc) }), state: 'open', created_at: '2026-01-01T00:00:00Z' };
  const github = { api: async () => ({ status: 200, doc: [] }) };
  const done = await handleForm({ event: { action: 'opened', issue, sender: user }, root, community: readCommunity(shared), blocked: [], contracts, github, repository: 'homesm/homesm-marketplace', now: NOW });
  return { ...done, said: done.answers.get(31) };
}

test("a page's item is one file, named by the id the page gives itself", () => {
  const read = item({ [FILE]: page() });
  assert.deepEqual(read.problems, []);
  assert.deepEqual([read.kind, read.recipes, read.meta.name, read.meta.summary, read.meta.homesm], ['page', [], 'Garden', "The garden's lights.", HOMESM_RANGE]);
  assert.match(problemsOf({}, 'octo-cat.yard'), /^\[folder_name\] garden\.page\.json: the page's id is garden, so its item's is <publisher>\.garden$/);
  for (const [files, why] of [
    [{ [FILE]: page(), 'b.page.json': page({ id: 'b' }) }, /\[item_kind\] holds 2 pages/],
    [{ [FILE]: page(), 'a.json': recipe() }, /\[item_kind\] holds a\.json, garden\.page\.json: an item is either/],
    [{ [FILE]: page(), 'a.card.html': card() }, /\[item_kind\]/],
  ]) assert.match(item(files).problems.join('\n'), why);
});

const LAMP = { type: 'device', device: { blank: 'lights' } };
const TEMPERATURE = { capability: 'temperature_measurement', value: 'temperature' };
const graph = (options) => ({ type: 'graph', device: { blank: 'lights' }, options: { ...TEMPERATURE, ...options } });
const when = (condition) => ({ cards: [{ ...LAMP, when: condition }] });
const test_ = (more) => ({ value: { device: { blank: 'lights' }, capability: 'onoff', value: 'on', equals: true, ...more } });
const web = (url) => ({ cards: [LAMP, { type: 'web', options: { url } }] });

test('what is wrong with a page is said with its place, in words', () => {
  for (const [more, why] of [
    // What no schema can say.
    [{ blanks: [...page().blanks, ...page().blanks] }, '/blanks/1/id: another one has the id lights'],
    [{ blanks: [{ id: 'lights', type: 'device', name: 'A', kind: 'hologram' }] }, '/blanks/0/kind: unknown kind hologram'],
    [{ cards: [LAMP, { type: 'room', place: { blank: 'yard' } }] }, '/cards/1/place/blank: the page has no blank yard'],
    [{ cards: [LAMP, { type: 'room', place: { blank: 'lights' } }] }, '/cards/1/place/blank: the blank lights is for a device, and a place belongs here'],
    [{ cards: [{ type: 'radar' }] }, '/blanks: no card uses the blank lights'],
    [{ cards: [LAMP, LAMP] }, '/cards/1/device: another card of type device has the blank lights'],
    [{ cards: [{ ...LAMP, options: { show: [{ capability: 'onoff', value: 'colour' }] } }] }, '/cards/0/options/show/0/value: onoff has no value colour'],
    [{ cards: [graph({ more: [{ device: { blank: 'x' }, ...TEMPERATURE }] })] }, '/cards/0/options/more/0/device/blank: the page has no blank x'],
    [{ cards: [{ ...graph({ min: 5, max: 5 }), type: 'gauge' }] }, '/cards/0/options/max: must be above min'],
    [when({ any: [{ all: [test_({ value: 'x' })] }] }), '/cards/0/when/any/0/all/0/value/value: onoff has no value x'],
    [when({ any: [{ all: [{ sun: 'up' }, { sun: 'up' }, { sun: 'up' }] }, { all: [{ sun: 'up' }, { sun: 'up' }, { sun: 'up' }] }] }), '/cards/0/when: holds 6 tests; at most 5'],
    [when({ time: { from: '07:00', to: '07:00' } }), '/cards/0/when/time/to: must not be the time it begins'],
    [{ cards: [LAMP, { type: 'clock', options: { zones: [{ zone: 'home' }, { zone: 'Europe//London' }] } }] }, "/cards/1/options/zones/1/zone: must be home, or a time zone's name such as Europe/London"],
    [{ cards: [LAMP, { type: 'button', options: { scene: { blank: 'lights' } } }] }, '/cards/1/options/scene/blank: the blank lights is for a device, and a scene belongs here'],
    ...['https://localhost/', 'https://a.localhost:8443/x', 'https://127.8.0.1', 'https://[::1]:80/', 'https://[0:0::1]/', 'https://[::ffff:127.0.0.1]/', 'https://0.0.0.0/', 'https://LOCALHOST./'].map((url) => [web(url), '/cards/1/options/url: must not be an address of the machine it is read on']),
    // What the schema refuses.
    [web('http://example.org/'), '/cards/1/options/url must be an address that begins with https://, without spaces or a sign-in'],
    [{ cards: [LAMP, { type: 'marketplace', options: { item: 'my_home.dial' } }] }, "/cards/1/options/item is a card of the home's own, which others do not have"],
    [{ cards: [{ ...LAMP, part: 'main' }] }, '/cards/0 holds part, which is of the home the page was made in'],
    [{ name: 'Garden ' }, '/name must be text on one line, with no space at its ends'],
  ]) assert.equal(problemsOf(more), `[schema] ${FILE}: ${why}`);
  for (const more of [web('https://example.org:8443/a?b#c'), web('https://[2001:db8::1]/'), { cards: [graph({ capability: 'vendor.acme.mood', value: 'mood' })] }, { summary: undefined }, { blanks: undefined, cards: [{ type: 'radar' }] }]) assert.equal(problemsOf(more), '');
});

test("a page's texts are held to the words of a label, and its other names to plain letters", () => {
  for (const [more, code, why] of [
    [{ name: 'Official garden' }, 'reserved_word', /the page's name holds "Official"/],
    [{ summary: 'Tested by HomeSM.' }, 'reserved_word', /the page's summary holds/],
    [{ blanks: [{ id: 'lights', type: 'device', name: 'L\u0430mps' }] }, 'lookalike', /\/blanks\/0\/name /],
    [{ cards: [{ ...LAMP, name: 'L\u200bamps' }] }, 'lookalike', /\/cards\/0\/name /],
  ]) {
    const { problems } = item({ [FILE]: page(more) });
    assert.deepEqual(codesOf(problems), [code], problems.join('\n'));
    assert.match(problems.join('\n'), why);
  }
  // What a text card says is its author's, in any language.
  assert.equal(problemsOf({ cards: [LAMP, { type: 'text', options: { text: 'Сад' } }] }), '');
});

test('a page comes by the form, its next version too, and two people have one of the same name', async () => {
  const done = await share(page());
  assert.deepEqual([done.result, [...done.files.keys()]], ['added', [`items/octo-cat.garden/${FILE}`, 'authors/octo-cat.garden.json']], done.said);
  const shared = community({ [`octo-cat.garden/${FILE}`]: page() });
  assert.equal((await share(page({ name: 'My garden' }), { shared })).result, 'updated');
  const other = await share(page(), { shared, author: OTHER });
  assert.deepEqual([other.result, [...other.files.keys()][0]], ['added', `items/someone-else.garden/${FILE}`], other.said);
  // A refusal has the line of the file it was sent with.
  const wrong = await share(page({ cards: [LAMP, LAMP] }));
  assert.equal(wrong.result, 'refused');
  assert.match(wrong.said, /- Line \d+: cards > 1 > device: another card of type device has the blank lights/);
  assert.match((await share(page({ name: 'Tested garden' }))).said, /- Line 5: the page's name holds "Tested"/);
});

test('the summary says what a page asks for, shows and needs, every text of it quoted; it is published as its author wrote it', () => {
  const doc = page({ cards: [LAMP, { type: 'radar' }, { type: 'radar' }, { type: 'text', options: { text: '# Hello\n<b>' } }, { type: 'web', options: { url: 'https://example.org/' } }, { type: 'marketplace', options: { item: 'someone-else.big_dial', devices: { value: [{ blank: 'lights' }] } } }] });
  const { problems, summary } = checkSubmission({ base: root, submission: after_merge(root, { [`items/octo-cat.garden/${FILE}`]: doc }), published: undefined, author: OCTO, commit: '0123456789abcdef0123456789abcdef01234567', contracts, authors: new Map() });
  assert.deepEqual(problems, []);
  for (const line of [
    '- Kind: a page of the home screen',
    '  - A home lists it as "Garden", explained as "The garden\'s lights."',
    '  - The person chooses: "The garden\'s lights" (a device, the kind "light")',
    '  - Its cards: device, 2 × radar, text, web, marketplace',
    '  - Texts it shows: "# Hello\\n<b>"',
    '  - Web pages it shows: "https://example.org/"',
    '  - Cards it needs from the marketplace: someone-else.big_dial',
  ]) assert.ok(summary.includes(`${line}\n`), `${line}\n--- in ---\n${summary}`);

  const out = join(folder('built'), 'site');
  const built = buildSite({ root, community: community({ [`octo-cat.garden/${FILE}`]: doc }), contracts, out, base: 'https://catalog.brand.test', issued: NOW });
  assert.deepEqual([built.problems, built.leftOut], [[], []]);
  assert.deepEqual(checkSite({ contracts, site: out, base: 'https://catalog.brand.test' }).problems, []);
  const { manifest } = JSON.parse(readFileSync(join(out, 'catalogue.json'), 'utf8')).items.find((i) => i.manifest.id === 'octo-cat.garden');
  assert.deepEqual([manifest.item, manifest.name, manifest.summary], ['page', 'Garden', "The garden's lights."]);
  const opened = openItemArchive(readFileSync(join(out, 'items/octo-cat.garden/1.0.0/octo-cat.garden-1.0.0.tar')));
  assert.deepEqual([opened.problem, [...opened.files.keys()], JSON.parse(opened.files.get(FILE))], [null, [FILE], doc]);
});
