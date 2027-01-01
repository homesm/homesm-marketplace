// The check of a submission: of a pull request, with the summary a person
// reads before they merge it (REVIEWING.md), and of a form, whose robot takes
// the same refusals (lib/robot.mjs).
//
// This check runs from the main branch's copy of the tools and reads the
// submission, the tree as it would be with it, as data in another folder: it
// compares the two trees file by file, reads the changed items' files, and
// runs nothing and installs nothing from the submission.
//
// The two trees are compared whole. The submission is a fresh checkout, so
// every file of it counts but git's own folder: a file added under
// node_modules/ or out/ is a change like any other. Only in the base, where
// the check's own packages are installed and a build may have run, are those
// two folders passed over. (`workingFolder` passes them
// over in the submission too, for a run on a PC against a folder someone
// works in; no workflow uses it, and tools/check-rules.mjs holds them to
// that.)
//
// Who the author is comes from GitHub, as the workflow passes it on: the
// account's permanent number and its login. Nothing the author wrote says who
// they are.
//
// The rules:
//
// - a pull request is a maintainer's, whatever it changes: the project's own
//   items (homesm.*), the tools, the workflows, the documents, the lists;
// - a community item comes by the form, never by a pull request. A new one's
//   id begins with the login, in lower case, of the account that sent it, and
//   a published one takes a change only from its own account;
// - the item itself passes the item's check (lib/item.mjs): what it is, what
//   a description reaches and where a password goes, what its texts may say;
// - a device description's id is in one item only, and so are a recipe's and
//   a card's.
//
// The summary has a fixed layout and is made from the item's content. Every
// text an author wrote is quoted in it, as JSON writes a string, on one
// line. Where it is shown as a page (a workflow run's summary), the whole of
// it stands in one block of plain text, which shows no heading, list, link
// or HTML of anyone's ([`fencedSummary`]): no author's words can pass for a
// line of the summary, fold a part of it away or draw anything over it.

import { within } from './codes.mjs';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { isOfficial, readItem } from './item.mjs';
import { ACCOUNT_LOGIN } from './names.mjs';
import { planItem, readRecord } from './record.mjs';
import { ITEM, listItems, readPublishers } from './repo.mjs';

/** Git's own folder: never a part of a tree. */
const GIT = new Set(['.git']);
/** What a checkout that is worked in holds besides the repository's contents. */
const WORKED_IN = new Set(['.git', 'node_modules', 'out']);

/** Every file under `dir`, by its place with "/" between its parts: its bytes, or null for what is no plain file. */
function tree(dir, skip) {
  const files = new Map();
  const visit = (folder, prefix) => {
    for (const name of readdirSync(folder).sort()) {
      if (prefix === '' && skip.has(name)) continue;
      const path = join(folder, name);
      const place = prefix ? `${prefix}/${name}` : name;
      const stat = lstatSync(path);
      if (stat.isDirectory()) visit(path, place);
      else files.set(place, stat.isFile() ? readFileSync(path) : null);
    }
  };
  if (existsSync(dir)) visit(dir, '');
  return files;
}

/**
 * The places that differ between two trees, in order, each with how: added,
 * changed, removed. `base` is a checkout the tools run from; `submission` a
 * fresh checkout, unless `workingFolder` says it is a folder someone works
 * in.
 */
export function changedPlaces(base, submission, { workingFolder = false } = {}) {
  const before = tree(base, WORKED_IN);
  const after = tree(submission, workingFolder ? WORKED_IN : GIT);
  const changes = [];
  for (const [place, bytes] of after) {
    const was = before.get(place);
    if (was === undefined) changes.push({ place, how: 'added', link: bytes === null });
    else if (bytes === null || was === null || !bytes.equals(was)) changes.push({ place, how: 'changed', link: bytes === null });
  }
  for (const place of before.keys()) if (!after.has(place)) changes.push({ place, how: 'removed', link: false });
  return changes.sort((a, b) => (a.place < b.place ? -1 : a.place > b.place ? 1 : 0));
}

const quoted = (text) => JSON.stringify(String(text));
/** A text on one line: what would end a line, or hide in one, becomes a space. */
const oneLine = (text) => String(text).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ');
/** An account as the pull request's event names one: its number and its login. */
const isAuthor = (a) => a !== null && typeof a === 'object' && Number.isSafeInteger(a.id) && a.id >= 1 && typeof a.login === 'string' && ACCOUNT_LOGIN.test(a.login);
const count = (n, one, many) => `${n} ${n === 1 ? one : many}`;

/**
 * The summary as a page shows it (Markdown with HTML, as a workflow run's
 * summary is): one line that says whose it is, and the whole summary in one
 * block of plain text. The block's fence is longer than any run of backticks
 * in the summary, and no line of the summary is an author's alone, so nothing
 * in it ends the block: what an author wrote is shown as the characters it
 * is.
 */
export function fencedSummary(summary) {
  const longest = Math.max(2, ...[...summary.matchAll(/`+/g)].map((m) => m[0].length));
  const fence = '`'.repeat(longest + 1);
  return `The check's summary of this pull request, as plain text. Nothing in the block below is formatted, whatever it holds.\n\n${fence}text\n${summary}${summary.endsWith('\n') ? '' : '\n'}${fence}\n`;
}

/** The lines that say what an item is, reaches and does, each with the file it is read from. */
const reachLines = (item) => item.reach.flatMap((part) => part.lines.map((line) => `${quoted(part.path)}: ${line}`));

/**
 * Checks a submission.
 *
 * `base` is the main branch's checkout, `submission` the tree after the
 * merge, `published` the folder published before (for its record; left out
 * before the first publishing), `author` the pull request's account as `{
 * id, login }`, `commit` the commit the summary describes, `contracts`
 * HomeSM's pinned contracts as the base has them, `workingFolder` whether the
 * submission is a folder someone works in. `authors` is given
 * for a form and for nothing else: who shared each community item, a Map of
 * an item's id to its account.
 *
 * Returns `{ problems, summary, repositoryChange, items }`: `summary` is the
 * text for the person who merges, `repositoryChange` says whether anything
 * outside items/ is changed, `items` the item folders touched.
 */
export function checkSubmission({ base, submission, published, author, commit, contracts, workingFolder = false, authors }) {
  const problems = [];
  const lines = [];
  const say = (line = '') => lines.push(line);
  const publishers = readPublishers(base);
  for (const p of publishers.problems) problems.push(`[publishers] publishers.json of the main branch: ${p}`);
  if (!isAuthor(author)) problems.push('[author_unknown] the check was not told who opened the pull request: the account\'s number and login');
  const maintainer = isAuthor(author) && publishers.maintainers.some((m) => m.id === author.id);
  const { record, problems: recordProblems } = readRecord(published, { must: published !== undefined });
  problems.push(...recordProblems.map((p) => `[record] ${p}`));

  const changes = changedPlaces(base, submission, { workingFolder });
  const outside = changes.filter((c) => !/^items\/[^/]+\/./.test(c.place));
  const folders = [...new Set(changes.filter((c) => /^items\/[^/]+\/./.test(c.place)).map((c) => c.place.split('/')[1]))];

  say('# Submission check');
  say();
  say(`- Commit: ${commit ? `\`${String(commit).replace(/[^0-9a-f]/gi, '').slice(0, 40)}\`` : 'not named'}. This summary describes that commit and no later one.`);
  say(`- Author: ${isAuthor(author) ? `\`${author.login}\`, GitHub account ${author.id}` : 'not known'}${maintainer ? ', a maintainer of this repository (publishers.json)' : ', not a maintainer'}`);
  say(`- Changed: ${count(changes.length, 'file', 'files')}${folders.length ? `, in ${folders.map((f) => quoted(`items/${f}`)).join(', ')}` : ''}${outside.length ? `, and outside the items: ${outside.map((c) => quoted(c.place)).join(', ')}` : ''}`);
  say();

  for (const c of changes) if (c.link) problems.push(`[not_a_file] ${quoted(c.place)}: is a link or another thing that is no plain file`);
  if (changes.length === 0) problems.push('[nothing_changed] the submission changes nothing');
  if (!maintainer && (authors === undefined || folders.some(isOfficial))) {
    problems.push("[maintainers_only] the project's own items, the tools, the workflows, the documents and the lists are changed by a pull request of a maintainer alone; a mistake in one of them is reported in an issue");
  }

  // Which descriptions, recipes and cards the other items of the tree hold, so that none is in two.
  const described = new Map();
  const recipes = new Map();
  const cards = new Map();
  for (const folder of listItems(submission).folders) {
    const id = folder.split(/[\\/]/).at(-1);
    if (folders.includes(id)) continue;
    const other = readItem(folder, { contracts });
    for (const d of other.descriptions) described.set(d, id);
    for (const r of other.recipes) recipes.set(r, id);
    for (const c of other.cards) cards.set(c, id);
  }

  const items = [];
  for (const id of folders) {
    const shown = ITEM.test(id) ? `items/${id}` : quoted(`items/${id}`);
    const folder = join(submission, 'items', id);
    const known = record.items[id];
    const theirs = authors?.get(id) ?? known?.author;
    const official = ITEM.test(id) && isOfficial(id);
    const own = [];
    const problem = (msg) => own.push(msg);
    if (!official && ITEM.test(id) && authors === undefined) problem("[use_the_form] a device description, a recipe, a card or a page of yours comes by the form, never by a pull request: press Share in the app, or open an issue with the form “Share a device description, a recipe, a card or a page”");
    if (theirs && isAuthor(author) && theirs.id !== author.id && !maintainer) {
      problem(`[not_the_author] this item's author is the account ${theirs.id} (${theirs.login}); a change to it comes from that account`);
    }
    if (!existsSync(folder)) {
      say(`## ${shown}: removed`);
      say();
      say(known ? `The item leaves the catalogue. Its id stays taken, and homes that installed it keep what they have. Last version: ${known.versions.at(-1).version}.` : 'The folder was never published.');
      say();
      for (const p of own) problems.push(within(shown, p));
      items.push({ id, removed: true });
      continue;
    }
    const item = readItem(folder, { contracts });
    own.push(...item.problems);
    for (const d of item.descriptions) {
      if (described.has(d)) problem(`[id_in_other_item] the device description ${d} is also in items/${described.get(d)}; a description's id is in one item only`);
    }
    for (const r of item.recipes) {
      if (recipes.has(r)) problem(`[id_in_other_item] the recipe ${r} is also in items/${recipes.get(r)}; a recipe's id is in one item only: a home that has one installed cannot install the other. Give the recipe an id of its own`);
    }
    for (const c of item.cards) {
      if (cards.has(c)) problem(`[id_in_other_item] the card ${c} is also in items/${cards.get(c)}; a card's id is in one item only. Give the card an id of its own`);
    }
    if (!official && isAuthor(author) && !theirs && id.split('.')[0] !== author.login.toLowerCase()) {
      problem(`[folder_not_login] a new item's id begins with the login, in lower case, of the account that shares it: ${author.login.toLowerCase()}.<name>, not ${id}`);
    }
    // Who the label will name, and the version the merge publishes.
    const account = theirs ?? (isAuthor(author) && !official ? { id: author.id, login: author.login } : undefined);
    const publisher = official ? publishers.official : { name: account?.login ?? 'unknown', url: `https://github.com/${account?.login ?? ''}` };
    const plan = item.kind && item.meta.name !== undefined ? planItem(item, known, publisher) : null;
    if (plan?.problem) problem(`[manifest] ${plan.problem}`);
    if (plan) for (const p of contracts.manifest(plan.manifest)) problem(`[manifest] the manifest the build would write does not fit HomeSM's schema: ${p}`);

    say(`## ${shown}: ${known ? (known.removed !== undefined ? 'an item that was removed, back' : 'a change to a published item') : 'a new item'}`);
    say();
    // First: a host written out, which only an Official item may name.
    for (const f of item.fixed) say(`- Writes a host out: ${quoted(f.address)}, in ${quoted(f.path)} (nothing a person enters is sent there)`);
    say(`- Kind: ${item.kind === 'device_descriptions' ? `device descriptions (${item.files.length})` : item.kind === 'recipe' ? 'a recipe' : item.kind === 'card' ? 'a card' : item.kind === 'page' ? 'a page of the home screen' : 'not an item'}`);
    say(`- Label in the app: ${official ? `Official · made and maintained by ${publishers.official.name}` : `Community · by ${account?.login ?? '?'} · not made or tested by ${publishers.official.name}`}`);
    if (plan) say(`- Version when merged: ${plan.version}${known ? (plan.changed ? `, after ${known.versions.at(-1).version}` : ', unchanged: its file would be the one already published') : ', its first'}`);
    if (item.meta.replaces) say(`- Takes over from: ${item.meta.replaces}${record.items[item.meta.replaces]?.author ? `, an item of the account ${record.items[item.meta.replaces].author.login}` : ', which was never published'} (REVIEWING.md, "An abandoned item")`);
    if (item.meta.testedWith) say(`- Says it was tested with: ${item.meta.testedWith.map(quoted).join(', ')}`);
    say('- Files, as they are published:');
    for (const file of item.files) say(`  - ${quoted(file.path)}, ${file.bytes.length} bytes, SHA-256 \`${file.sha256}\``);
    say();
    say('### What it is, reaches and does, read from its files');
    say();
    for (const part of item.reach) {
      say(`- ${part.title}, in ${quoted(part.path)}:`);
      for (const line of part.lines) say(`  - ${line}`);
    }
    if (!item.reach.length) say('- Nothing could be read.');
    say();
    // For an item that is in the main branch already: which of those lines
    // are new and which are gone, so that nobody compares from memory.
    const was = existsSync(join(base, 'items', id)) ? readItem(join(base, 'items', id), { contracts }) : null;
    if (was) {
      const [before, after] = [reachLines(was), reachLines(item)];
      const added = after.filter((line) => !before.includes(line));
      const removed = before.filter((line) => !after.includes(line));
      say('### What this version changes, against the one in the main branch');
      say();
      for (const line of added) say(`- Added: ${line}`);
      for (const line of removed) say(`- Removed: ${line}`);
      if (!added.length && !removed.length) say('- No line of what it is, reaches and does; its files differ in something those lines do not show.');
      say();
    }
    say("### The author's own words, quoted and not checked");
    say();
    say(`- Name${item.meta.nameFrom ? ` (from ${quoted(item.meta.nameFrom)})` : ''}: ${item.meta.name === undefined ? 'none' : quoted(item.meta.name)}`);
    say(`- Summary${item.meta.summaryFrom ? ` (from ${quoted(item.meta.summaryFrom)})` : ''}: ${item.meta.summary === undefined ? 'none' : quoted(item.meta.summary)}`);
    say();
    for (const p of own) problems.push(within(shown, p));
    items.push({ id, removed: false, version: plan?.version });
  }

  if (outside.length && maintainer) {
    say('## Changes outside the items');
    say();
    say('A maintainer\'s change to the repository itself. The repository\'s own check (`sh tools/check.sh`) runs on it in the job `tools`.');
    say();
  }
  // A problem may quote a file's name or a member's name as the author wrote it: on one line, like everything else.
  const told = problems.map(oneLine);
  say(`## Result: ${told.length ? `refused, ${count(told.length, 'problem', 'problems')}` : 'the check found nothing wrong'}`);
  say();
  for (const p of told) say(`- ${p}`);
  if (!told.length) say('A person merges: the check says what a submission is, not whether it is wanted.');
  return { problems: told, summary: `${lines.map(oneLine).join('\n')}\n`, repositoryChange: outside.length > 0, items };
}
