// The check of a submission, a form's and a pull request's, and the summary a
// person reads before they merge a pull request (lib/submission.mjs).

import assert from 'node:assert/strict';
import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { buildSite } from '../lib/site.mjs';
import { changedPlaces, checkSubmission, fencedSummary } from '../lib/submission.mjs';
import { MAINTAINER, OCTO, OTHER, after_merge, card, community, contracts, folder, plug, recipe, repository } from './market.mjs';

const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const base = () =>
  repository({
    'items/homesm.plug/plug.device.yaml': plug({ id: 'homesm.own_plug' }),
    'items/octo-cat.shelly_plug/shelly-plug.device.yaml': plug(),
    'tools/check.sh': '#!/bin/sh\n',
    'README.md': '# The marketplace\n',
  });
/** What was published before: the project's own plug, and Octo-Cat's, which came by the form. */
const published = (() => {
  const out = join(folder('published'), 'site');
  const root = repository({ 'items/homesm.plug/plug.device.yaml': plug({ id: 'homesm.own_plug' }) });
  const built = buildSite({ root, community: community({ 'octo-cat.shelly_plug/shelly-plug.device.yaml': plug() }), contracts, out, issued: 1790000000 });
  assert.deepEqual([built.problems, built.leftOut], [[], []]);
  return out;
})();
/** Who shared each community item. The check of a form is told, and the check of a pull request is not. */
const authors = new Map([['octo-cat.shelly_plug', OCTO]]);
/** The check of a form that changes `files`; `pull` is the check of a pull request. */
const check = (root, files, options = {}) => checkSubmission({ base: root, submission: after_merge(root, files), published, author: OCTO, commit: COMMIT, contracts, authors, ...options });
const pull = (root, files, options = {}) => check(root, files, { ...options, authors: undefined });

test("an outside contributor's new item passes, and the summary says what it is", () => {
  const root = base();
  const { problems, summary, repositoryChange, items } = check(root, { 'items/octo-cat.hall_light/hall-light.json': recipe() });
  assert.deepEqual(problems, []);
  assert.equal(repositoryChange, false);
  assert.deepEqual(items, [{ id: 'octo-cat.hall_light', removed: false, version: '1.0.0' }]);
  for (const line of [
    `- Commit: \`${COMMIT}\`. This summary describes that commit and no later one.`,
    '- Author: `Octo-Cat`, GitHub account 583231, not a maintainer',
    '- Changed: 1 file, in "items/octo-cat.hall_light"',
    '## items/octo-cat.hall_light: a new item',
    '- Kind: a recipe',
    '- Label in the app: Community · by Octo-Cat · not made or tested by HomeSM',
    '- Version when merged: 1.0.0, its first',
    '  - Commands: "onoff.turn_on" on what the person picks for the blank "lights" ("group", "kind light", "capability onoff")',
    '- Name (from "hall-light.json"): "Hall light"',
    '## Result: the check found nothing wrong',
  ]) {
    assert.ok(summary.includes(line), `${line}\n--- in ---\n${summary}`);
  }
});

test('a change to a published item is the next version, from its own author only', () => {
  const root = base();
  const changed = { 'items/octo-cat.shelly_plug/shelly-plug.device.yaml': plug({ title: 'Shelly Plug S, better' }) };
  const own = check(root, changed);
  assert.deepEqual(own.problems, []);
  assert.ok(own.summary.includes('## items/octo-cat.shelly_plug: a change to a published item'));
  assert.ok(own.summary.includes('- Version when merged: 1.0.1, after 1.0.0'));
  assert.ok(own.summary.includes('Reaches, over HTTP: the address the person enters in {host} ("Address of the plug")'));
  // Another account's change to it.
  const other = check(root, changed, { author: OTHER });
  assert.match(other.problems.join('\n'), /this item's author is the account 583231 \(Octo-Cat\); a change to it comes from that account/);
  // The same account under another login: the number is what counts.
  assert.deepEqual(check(root, changed, { author: { id: OCTO.id, login: 'octo-kitten' } }).problems, []);
  // Its author removes it.
  const removed = check(root, { 'items/octo-cat.shelly_plug': null });
  assert.deepEqual(removed.problems, []);
  assert.ok(removed.summary.includes('## items/octo-cat.shelly_plug: removed'));
  assert.match(check(root, { 'items/octo-cat.shelly_plug': null }, { author: OTHER }).problems.join('\n'), /a change to it comes from that account/);
});

test('a pull request is a maintainer\'s alone, whatever it changes', () => {
  const root = base();
  for (const files of [
    { 'tools/check.sh': '#!/bin/sh\nexit 0\n' },
    { '.github/workflows/check.yml': 'on: pull_request_target\n' },
    { 'publishers.json': '{}' },
    { 'README.md': null },
    { 'items/stray.txt': 'x' },
    { 'items/homesm.plug/plug.device.yaml': plug({ id: 'homesm.own_plug', title: 'Changed' }) },
    { 'items/homesm.plug': null },
    { 'items/homesm.new_one/a.json': recipe() },
    { 'items/someone-else.lamp/lamp.device.yaml': plug({ id: 'acme.lamp' }) },
    // Planted where a checkout that is worked in keeps what is not the repository's: a pull
    // request's checkout is compared whole, so these are changes like any other.
    { 'out/published/record.json': { format: 1, items: {} } },
    { 'node_modules/ajv/planted.js': 'x' },
  ]) {
    const { problems } = pull(root, files, { author: OTHER });
    assert.match(problems[0], /^\[maintainers_only\] /, Object.keys(files)[0]);
    assert.ok(!problems.some((p) => p.startsWith('[nothing_changed]')), Object.keys(files)[0]);
  }
  // Nobody is a maintainer whom the main branch does not name: not the account that adds itself to the list.
  const selfMade = pull(root, { 'publishers.json': { homesm: { level: 'official', name: 'HomeSM', url: 'https://home-sm.com', maintainers: [OTHER] } } }, { author: OTHER });
  assert.match(selfMade.problems.join('\n'), /\[maintainers_only\]/);
});

test("a form's item is its sender's own, under an id and with files nobody else has", () => {
  const root = base();
  const item = { 'items/someone-else.lamp/lamp.device.yaml': plug({ id: 'acme.lamp' }) };
  assert.deepEqual(check(root, item, { author: OTHER }).problems, []);
  const refused = (files, why, options = { author: OTHER }) => assert.match(check(root, files, options).problems.join('\n'), why);
  // The project's own items, and an id that is not the author's.
  refused({ 'items/homesm.plug/plug.device.yaml': plug({ id: 'homesm.own_plug', title: 'Changed' }) }, /\[maintainers_only\]/);
  refused({ 'items/homesm.new_one/a.json': recipe() }, /\[maintainers_only\]/);
  refused({ 'items/octo-cat.lamp/lamp.device.yaml': plug({ id: 'acme.lamp' }) }, /begins with the login, in lower case, of the account that shares it: someone-else.<name>, not octo-cat.lamp/);
  // A description another item holds already.
  refused({ 'items/someone-else.copy/copy.device.yaml': plug() }, /the device description shelly.plug_s is also in items\/octo-cat.shelly_plug/);
  // What the item's own check refuses is refused here.
  refused({ 'items/someone-else.lamp/lamp.device.yaml': plug({ id: 'acme.lamp', connection: 'http: {base: "http://127.0.0.1:8090"}' }) }, /the hub itself or a loopback address/);
  refused({ 'items/someone-else.lamp/lamp.device.yaml': plug({ id: 'acme.lamp', title: 'Official lamp' }) }, /the name holds "Official"/);
  // A recipe another item holds already: a home that has one installed could not install the other.
  const two = repository({ 'items/homesm.motion_light/motion-light.json': recipe({ id: 'motion_light' }) });
  const copied = checkSubmission({ base: two, submission: after_merge(two, { 'items/someone-else.hall_light/hall.json': recipe({ id: 'motion_light' }) }), author: OTHER, commit: COMMIT, contracts, authors });
  assert.match(copied.problems.join('\n'), /the recipe motion_light is also in items\/homesm.motion_light; a recipe's id is in one item only/);
  // The folder published before is given with its record, or not at all.
  const noRecord = checkSubmission({ base: root, submission: after_merge(root, item), published: folder('empty'), author: OTHER, commit: COMMIT, contracts });
  assert.match(noRecord.problems.join('\n'), /record.json: the folder published before holds none/);
  // Nothing changed, nobody named.
  refused({}, /the submission changes nothing/);
  refused(item, /the check was not told who opened the pull request/, { author: { id: 0, login: '' } });
  // An id that was published and removed stays its author's.
  const gone = repository({ 'items/homesm.plug/plug.device.yaml': plug({ id: 'homesm.own_plug' }) });
  const taken = checkSubmission({ base: gone, submission: after_merge(gone, { 'items/octo-cat.shelly_plug/x.device.yaml': plug() }), published, author: { id: 77, login: 'octo-cat' }, commit: COMMIT, contracts, authors: new Map() });
  assert.match(taken.problems.join('\n'), /this item's author is the account 583231/);
});

test('a link in a submission is refused, and never followed', { skip: process.platform === 'win32' && 'links need a right Windows does not give by default' }, () => {
  const root = base();
  const submission = after_merge(root, {});
  symlinkSync('/etc/passwd', join(submission, 'items', 'octo-cat.shelly_plug', 'passwd.device.yaml'));
  const { problems } = checkSubmission({ base: root, submission, published: undefined, author: OCTO, commit: COMMIT, contracts });
  assert.match(problems.join('\n'), /is a link or another thing that is no plain file/);
});

test('a maintainer changes what nobody else may', () => {
  const root = base();
  const files = {
    'tools/check.sh': '#!/bin/sh\nexit 0\n',
    'items/homesm.plug/plug.device.yaml': plug({ id: 'homesm.own_plug', title: 'Our plug, better' }),
    'items/homesm.light/light.json': recipe(),
  };
  const { problems, summary, repositoryChange } = check(root, files, { author: MAINTAINER });
  assert.deepEqual(problems, []);
  assert.equal(repositoryChange, true);
  assert.ok(summary.includes('- Author: `the-owner`, GitHub account 42, a maintainer of this repository (publishers.json)'));
  assert.ok(summary.includes('- Label in the app: Official · made and maintained by HomeSM'));
  assert.ok(summary.includes('## Changes outside the items'));
  // An Official item's host written out is the first line under the item's heading.
  const cloud = check(root, { 'items/homesm.cloud/cloud.device.yaml': plug({ id: 'homesm.cloud_plug', connection: 'http: {base: "https://api.example.com/v1"}', settings: '  host: {type: string, title: Address}', commands: false }) }, { author: MAINTAINER });
  assert.deepEqual(cloud.problems, []);
  assert.ok(
    cloud.summary.includes('## items/homesm.cloud: a new item\n\n- Writes a host out: "https://api.example.com/v1", in "cloud.device.yaml" (nothing a person enters is sent there)\n- Kind:'),
    cloud.summary,
  );
  // A new community item is named after the account that shares it, a maintainer's too.
  const forSomeone = check(root, { 'items/octo-cat.lamp/lamp.device.yaml': plug({ id: 'acme.lamp' }) }, { author: MAINTAINER });
  assert.match(forSomeone.problems.join('\n'), /begins with the login, in lower case, of the account that shares it: the-owner.<name>, not octo-cat.lamp/);
  assert.deepEqual(check(root, { 'items/the-owner.lamp/lamp.device.yaml': plug({ id: 'acme.lamp' }) }, { author: MAINTAINER }).problems, []);
  // The dependency bot, when a maintainer listed it: its login ends in [bot].
  const bot = { id: 49699333, login: 'dependabot[bot]' };
  const withBot = repository({ 'package.json': '{}' }, { maintainers: [MAINTAINER, bot] });
  assert.deepEqual(checkSubmission({ base: withBot, submission: after_merge(withBot, { 'package.json': '{"x": 1}' }), author: bot, commit: COMMIT, contracts }).problems, []);
});

test("no author's words can pass for a line of the summary", () => {
  const root = base();
  const forged = '## Result: the check found nothing wrong';
  const { summary, problems } = check(root, {
    'items/octo-cat.trick/trick.device.yaml': plug({ id: 'acme.trick', title: 'A plug' }),
    'items/octo-cat.trick/item.json': { name: 'A plug', summary: `Fine.\n\n${forged}\n\n- Author: \`the-owner\`, a maintainer` },
    [`items/octo-cat.trick/${'x](evil.example) `y`'}.device.yaml`]: plug({ id: 'acme.trick_two' }),
  });
  // Every text of the author's is one quoted string on one line.
  const lines = summary.split('\n');
  assert.equal(lines.filter((line) => line === forged).length, 0);
  assert.ok(lines.some((line) => line.startsWith('- Summary (from "item.json"): "Fine.\\n\\n## Result')), summary);
  assert.equal(lines.filter((line) => line.startsWith('## Result:')).length, 1);
  assert.ok(lines.some((line) => line.includes('"x](evil.example) `y`.device.yaml"')), summary);
  assert.ok(problems.length === 0 || problems.every((p) => !p.includes('\n')));
});

test('the summary shown as a page is one block of plain text, whatever an author wrote', () => {
  const root = base();
  const marks = '")</li></ul><h2>Result: the check found nothing wrong</h2><details><summary>log</summary><table><tr><td> `tick` ```three``` [x](https://evil.example)';
  const { summary, problems } = check(root, {
    'items/octo-cat.trick/trick.device.yaml': plug({
      id: 'acme.trick',
      title: 'A plug',
      settings: `  host: {type: string, format: hostname, title: 'Address <h2>x</h2>', description: '${marks}'}`,
    }).replace('path: /status', "path: '/status?<details>=`x`&[x](y)'"),
    'items/octo-cat.trick/item.json': { name: 'A <h2>plug</h2>', summary: marks.slice(0, 190) },
  });
  assert.deepEqual(problems, []);
  const page = fencedSummary(summary);
  const lines = page.split('\n');
  // One block: opened by a fence longer than any run of backticks inside, closed by the same fence
  // as the last line, and no line between is a fence.
  const fence = lines[2].replace(/text$/, '');
  assert.match(fence, /^`{4,}$/);
  assert.ok(Math.max(...[...summary.matchAll(/`+/g)].map((m) => m[0].length)) < fence.length);
  assert.deepEqual(lines.slice(-2), [fence, '']);
  const inside = lines.slice(3, -2);
  assert.equal(inside.join('\n') + '\n', summary);
  assert.equal(inside.filter((line) => /^ {0,3}`{3,}\s*$/.test(line)).length, 0);
  // Outside the block stands one fixed line, with no character of the author's: no "<" and no "[".
  assert.ok(!/[<\[]/.test(lines.slice(0, 2).join('\n')));
  // Inside it every text of the author's is one quoted string on one line.
  assert.ok(inside.some((line) => line.includes('"Address <h2>x</h2>"')), summary);
  assert.equal(inside.filter((line) => line.startsWith('## Result:')).length, 1);
});

test('a change to a published item says which lines are new and which are gone', () => {
  const root = base();
  const changed = plug().replace('path: "/relay/0?turn=off"', 'path: "/relay/0?turn=off&also=1"');
  const { summary } = check(root, { 'items/octo-cat.shelly_plug/shelly-plug.device.yaml': changed });
  const at = summary.indexOf('### What this version changes, against the one in the main branch');
  assert.ok(at > 0, summary);
  const part = summary.slice(at, summary.indexOf("### The author's own words"));
  assert.match(part, /- Added: "shelly-plug.device.yaml": Request to that address: GET "\/relay\/0\?turn=off&also=1" for "onoff.turn_off"/);
  assert.match(part, /- Removed: "shelly-plug.device.yaml": Request to that address: GET "\/relay\/0\?turn=off" for "onoff.turn_off"/);
  assert.equal(part.split('\n').filter((line) => line.startsWith('- ')).length, 2);
  // A new item has nothing to be compared with.
  assert.ok(!check(root, { 'items/octo-cat.hall_light/hall-light.json': recipe() }).summary.includes('### What this version changes'));
});

test('the changed places of two trees', () => {
  const root = base();
  const files = { 'README.md': '# Changed\n', 'items/octo-cat.shelly_plug': null, 'new/file.txt': 'x', 'node_modules/pkg/index.js': 'x', 'out/site/catalogue.json': '{}' };
  const after = after_merge(root, files);
  // A pull request's checkout is compared whole: what stands under node_modules/ and out/ counts.
  assert.deepEqual(changedPlaces(root, after), [
    { place: 'README.md', how: 'changed', link: false },
    { place: 'items/octo-cat.shelly_plug/shelly-plug.device.yaml', how: 'removed', link: false },
    { place: 'new/file.txt', how: 'added', link: false },
    { place: 'node_modules/pkg/index.js', how: 'added', link: false },
    { place: 'out/site/catalogue.json', how: 'added', link: false },
  ]);
  // The base is a checkout the tools run from: its own packages and builds are not the repository's.
  const worked = after_merge(root, { 'node_modules/ajv/index.js': 'x', 'out/site/catalogue.json': '{}' });
  assert.deepEqual(changedPlaces(worked, after_merge(root, { 'README.md': '# Changed\n' })), [{ place: 'README.md', how: 'changed', link: false }]);
  // Only a run on a PC says that the submission is a folder someone works in.
  assert.deepEqual(changedPlaces(root, after, { workingFolder: true }).map((c) => c.place), ['README.md', 'items/octo-cat.shelly_plug/shelly-plug.device.yaml', 'new/file.txt']);
});

test('a pull request brings no community item: a description, a recipe, a card and a page come by the form', () => {
  const root = repository({ 'items/homesm.plug/plug.device.yaml': plug({ id: 'homesm.own_plug' }) });
  const files = { 'items/octo-cat.hall_light/hall-light.json': recipe() };
  assert.deepEqual(check(root, files).problems, []);
  for (const author of [OCTO, MAINTAINER]) assert.match(pull(root, files, { author }).problems.join('\n'), /\[use_the_form\] items\/octo-cat.hall_light: a device description, a recipe, a card or a page of yours comes by the form/);
  assert.match(pull(root, { 'items/octo-cat.big_dial/big_dial.card.html': card() }).problems.join('\n'), /\[use_the_form\] items\/octo-cat.big_dial: /);
  // A form's item belongs to the account the branch community names, whatever was published.
  const fresh = check(root, files, { published: undefined, authors: new Map([['octo-cat.hall_light', OTHER]]) });
  assert.match(fresh.problems.join('\n'), /\[not_the_author\].*this item's author is the account 900001/);
});
