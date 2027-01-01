// The robot: what becomes of a form someone sent, and of the releases of the
// apps that are linked. It reads what people wrote as data, asks GitHub who
// they are, and says what the branch community is to hold; it writes nothing
// there itself. A job without any right to write runs it, and another, which
// runs none of it, carries out what it wrote down (tools/publish-community.sh,
// tools/answer.sh).
//
// Both functions return what happened as `{ result, files, remove, answers,
// close, log }`: `files` a Map of places on the branch to their bytes,
// `remove` the item folders to take away, `answers` a Map of a form's number
// to the answer in its thread, `close` the forms that are done.

import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { ANSWERS, problemLines } from './answer.mjs';
import { checkRelease, compareVersions, readRelease, repositoryOf } from './app.mjs';
import { cardText } from './card.mjs';
import { codesOf } from './codes.mjs';
import { documentBytes, itemsOf } from './community.mjs';
import { readForm } from './form.mjs';
import { isOfficial, readItem } from './item.mjs';
import { LOGIN, reservedWord } from './names.mjs';
import { CARD_SUFFIX, DESCRIPTION_SUFFIX, FORMS_A_DAY_MOST, ITEMS_AN_ACCOUNT_MOST, OPEN_SUBMISSIONS_MOST, PAGE_SUFFIX, RECIPE_SUFFIX, VERSIONS_MOST } from './policy.mjs';
import { REPOSITORY_NAME, blockOf } from './repo.mjs';
import { checkSubmission } from './submission.mjs';
import { readWritten } from './written.mjs';

const nothing = (result) => ({ result, files: new Map(), remove: [], answers: new Map(), close: [], log: [] });
const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

// ---------------------------------------------------------------- one form

/**
 * What becomes of the form of an `issues` event (`event`, as GitHub wrote
 * it). `root` is the checkout of the main branch, `community` the branch
 * community as readCommunity gives it, `repository` this repository's name,
 * `apps` whether the catalogue lists apps, which an app's author is told.
 * `result` is `added`, `updated`, `unchanged`, `refused`, `later` or
 * `ignored`.
 */
export async function handleForm({ event, root, community, blocked, contracts, github, repository, now }) {
  const issue = event?.issue;
  const author = { id: issue?.user?.id, login: issue?.user?.login };
  const form = issue?.pull_request ? null : readForm(issue?.body);
  if (!form) return { ...nothing('ignored'), log: ['The issue is not one of the two forms: it is left alone'] };
  if (!Number.isSafeInteger(author.id) || typeof author.login !== 'string' || !LOGIN.test(author.login)) return { ...nothing('ignored'), log: ['The form was sent by no person\'s account: it is left alone'] };
  // What a form says is its author's word only while nobody else wrote it.
  if (event.sender?.id !== author.id) return { ...nothing('ignored'), log: ['The form was changed by another account than the one that sent it: it is left alone'] };

  const reply = (result, text, more = {}) => {
    const done = { ...nothing(result), ...more };
    done.answers = new Map([[issue.number, text]]);
    if (['added', 'updated', 'unchanged'].includes(result)) done.close = [issue.number];
    return done;
  };
  if (!form.licence) return reply('refused', ANSWERS.licence());

  const { status, doc: issues } = await github.api(`/repos/${repository}/issues?creator=${encodeURIComponent(author.login)}&state=all&sort=created&direction=desc&per_page=100`);
  if (status === 200 && Array.isArray(issues)) {
    const theirs = issues.filter((i) => !i.pull_request && i.user?.id === author.id && readForm(i.body));
    if (issue.state === 'open' && theirs.filter((i) => i.state === 'open').length > OPEN_SUBMISSIONS_MOST) return reply('later', ANSWERS.many({ open: OPEN_SUBMISSIONS_MOST }));
    if (theirs.filter((i) => Date.parse(i.created_at) / 1000 > now - 86400).length > FORMS_A_DAY_MOST) return reply('later', ANSWERS.many({ today: FORMS_A_DAY_MOST }));
  }
  const context = { form, issue, author, root, community, blocked, contracts, github, now, reply };
  return form.kind === 'share' ? shareForm(context) : appForm(context);
}

/** The id a file gives itself, or undefined, and the line of each place in it. `suffix` is how its name ends. */
function readFile(text, suffix) {
  let said = text;
  if (suffix === CARD_SUFFIX) {
    try {
      said = cardText(text);
    } catch {
      return { id: undefined, lines: new Map() };
    }
  }
  // A recipe, a card's document and a page are JSON, which this reader reads too; it gives the lines of all.
  const { doc, lines } = readWritten(said);
  let own = doc;
  if (suffix !== DESCRIPTION_SUFFIX) {
    try {
      own = JSON.parse(said);
    } catch {
      own = undefined;
    }
  }
  const id = isObject(own) && typeof own.id === 'string' && /^[A-Za-z0-9][A-Za-z0-9_.-]{0,99}$/.test(own.id) ? own.id : undefined;
  return { id, lines };
}

/** A form that shares a device description, a recipe, a card or a page. */
function shareForm({ form, issue, author, root, community, blocked, contracts, reply }) {
  const refuse = (...lines) => reply('refused', ANSWERS.refused({ lines: lines.map((line) => `- ${line}`) }));
  if (form.text === '') return refuse('The text of the file is missing. In the app, press “Copy the file\'s text” and paste it there.');
  const suffix = [DESCRIPTION_SUFFIX, PAGE_SUFFIX, RECIPE_SUFFIX, CARD_SUFFIX].find((s) => form.file.endsWith(s));
  if (!suffix) return refuse(`The file's name ends in ${DESCRIPTION_SUFFIX} for a device description, in ${RECIPE_SUFFIX} for a recipe, in ${CARD_SUFFIX} for a card, or in ${PAGE_SUFFIX} for a page.`);
  const { id: own, lines } = readFile(form.text, suffix);
  const stem = own ?? form.file.slice(0, -suffix.length);
  const name = stem.replace(/[.-]/g, '_').toLowerCase();
  if (!/^[a-z][a-z0-9_]{0,63}$/.test(name)) return refuse('The id does not make a name the Marketplace takes: begin it with a letter and keep it under 64 characters, with letters, digits, dots and underscores.');

  // The same account's item of that name, also when the account had another login then.
  const mine = [...community.authors].filter(([, a]) => a.id === author.id).map(([id]) => id);
  const id = mine.find((i) => i.split('.')[1] === name) ?? `${author.login.toLowerCase()}.${name}`;
  const block = blockOf(blocked, { id });
  if (block) return reply('refused', ANSWERS.blocked(block));
  if (community.apps.has(id)) return refuse('You have an app with this id in the Marketplace. Give the file an id of its own.');
  const file = `${stem}${suffix}`;
  const place = `items/${id}/${file}`;
  const bytes = Buffer.from(form.text, 'utf8');
  const folder = community.items.find((f) => f.split(/[\\/]/).at(-1) === id);
  if (folder) {
    const there = readdirSync(folder);
    if (there.length === 1 && there[0] === file && readFileSync(join(folder, file)).equals(bytes)) return reply('unchanged', ANSWERS.unchanged({ id }));
  } else if (itemsOf(community, author.id).length >= ITEMS_AN_ACCOUNT_MOST) return refuse(`You have ${ITEMS_AN_ACCOUNT_MOST} items in the Marketplace, which is the most one account may have.`);

  // The tree as it is, and as it would be, as the check of a pull request compares them.
  const scratch = mkdtempSync(join(tmpdir(), 'homesm-form-'));
  try {
    const [base, submission] = [join(scratch, 'base'), join(scratch, 'submission')];
    for (const tree of [base, submission]) {
      mkdirSync(join(tree, 'items'), { recursive: true });
      cpSync(join(root, 'publishers.json'), join(tree, 'publishers.json'));
      if (existsSync(join(root, 'items'))) cpSync(join(root, 'items'), join(tree, 'items'), { recursive: true });
      for (const f of community.items) cpSync(f, join(tree, 'items', f.split(/[\\/]/).at(-1)), { recursive: true });
    }
    rmSync(join(submission, 'items', id), { recursive: true, force: true });
    mkdirSync(join(submission, 'items', id));
    writeFileSync(join(submission, ...place.split('/')), bytes);
    const { problems } = checkSubmission({ base, submission, author, authors: community.authors, contracts });
    if (problems.length) return reply('refused', ANSWERS.refused({ lines: problemLines(problems, { lines, shown: [`items/${id}: `, `${file}: `] }) }), { log: [`Refused: ${codesOf(problems).join(', ')}`] });
    const item = readItem(join(submission, 'items', id), { contracts });
    const files = new Map([
      [place, bytes],
      [`authors/${id}.json`, documentBytes({ id: author.id, login: author.login, issue: issue.number })],
    ]);
    const again = folder !== undefined;
    return reply(again ? 'updated' : 'added', ANSWERS.shared({ name: item.meta.name, id, again }), { files, log: [`${again ? 'Updated' : 'Added'}: ${id}`] });
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
}

/** What GitHub says of a repository: its numbers and its name now, or null when it is not there or not public. */
async function numbersOf(github, path) {
  const { status, doc } = await github.api(path);
  const name = String(doc?.full_name ?? '').toLowerCase();
  if (status !== 200 || doc?.private !== false || !REPOSITORY_NAME.test(name) || !Number.isSafeInteger(doc.id) || !Number.isSafeInteger(doc.owner?.id) || !LOGIN.test(doc.owner.login ?? '')) return null;
  return { repository: { name, id: doc.id, owner: doc.owner.id }, owner: { id: doc.owner.id, login: doc.owner.login }, organisation: doc.owner.type === 'Organization' };
}

const linkFile = (app) => {
  const { id, repository, owner, sender, issue, versions, paused, refused } = app;
  return [`apps/${id}.json`, documentBytes({ id, repository, owner, sender, issue, versions: versions.slice(-VERSIONS_MOST), ...(paused ? { paused } : {}), ...(refused ? { refused } : {}) })];
};
/** An app's problems, which are sentences for its author already. */
const asLines = (problems) => problems.map((p) => `- ${p.replace(/^\[[a-z0-9_]+\] /, '').replace(/^the /, 'The ')}`);

/**
 * The app of a repository that is not linked yet, by its newest release: `{
 * app }`, or `{ problems }`, or `{ block }` when its id is blocked.
 */
async function newApp({ repository, owner }, { community, blocked, contracts, github }) {
  const release = await readRelease(github, repository.name, { contracts });
  if (release.problems.length) return { problems: release.problems };
  const { problems, version } = await checkRelease(github, repository.name, release.doc, { contracts, owner: owner.login.toLowerCase() });
  if (problems.length) return { problems };
  const { id } = version.manifest;
  const block = blockOf(blocked, { id });
  if (block) return { block };
  const before = community.apps.get(id);
  if (before && before.owner.id !== owner.id) return { problems: [`[not_the_author] The id ${id} is another account's.`] };
  if (before && !before.removed) return { problems: [`[repository_changed] The app ${id} is in the Marketplace from another repository, ${before.repository.name}. A maintainer takes that one out first; say so here.`] };
  if (community.authors.has(id)) return { problems: [`[id_taken] You shared a file with the id ${id}. Give the app an id of its own.`] };
  if (before?.versions.some((v) => v.version === version.version && v.sha256 !== version.sha256)) return { problems: [replaced(version.version)] };
  return { app: { id, repository, owner, versions: [...(before?.versions ?? []).filter((v) => compareVersions(v.version, version.version) < 0), version] } };
}

/** A form that links an app's repository. */
async function appForm({ form, issue, author, community, blocked, contracts, github, now, reply }) {
  const refuse = (problems) => reply('refused', ANSWERS.linkRefused({ lines: asLines(problems) }), { log: [`Refused: ${codesOf(problems).join(', ')}`] });
  const typed = repositoryOf(form.repository);
  if (!typed) return refuse(['[address] The address is not one of a repository on GitHub, such as https://github.com/octo-cat/desk-plug.']);
  const seen = await numbersOf(github, `/repos/${typed.owner}/${typed.name}`);
  if (!seen) return refuse(['[address] There is no such public repository on GitHub.']);
  const { repository, owner } = seen;
  const block = blockOf(blocked, { repository: repository.name });
  if (block) return reply('refused', ANSWERS.blocked(block));
  const word = reservedWord(owner.login);
  if (word) return refuse([`[login_reserved] The owner's name holds "${word}", which no community item's id does.`]);
  // An organisation's account sends no form: anyone links its app, whose id names the organisation.
  if (owner.id !== author.id && !seen.organisation) return refuse([`[not_the_owner] The repository belongs to ${owner.login}. That account sends this form.`]);

  const known = [...community.apps.values()].find((app) => app.repository.id === repository.id && !app.removed);
  if (known) {
    if (known.repository.owner !== repository.owner) return refuse(['[owner_changed] This repository is in the Marketplace under its owner before. A maintainer takes that app out first; say so here.']);
    const done = await lookAtApp({ ...known, issue: issue.number, sender: author }, { community, blocked, contracts, github, now, asked: true });
    if (done.result === 'unchanged' && known.paused) return reply('later', ANSWERS.paused({ lines: ['- A maintainer looks at it before a new version is taken.'] }));
    const { text = ANSWERS.unchanged({ id: known.id }) } = done;
    return reply(['taken', 'back'].includes(done.result) ? 'updated' : done.result === 'unchanged' ? 'unchanged' : 'refused', text, { files: done.app ? new Map([linkFile(done.app)]) : new Map(), log: done.log });
  }

  if (itemsOf(community, owner.id).length >= ITEMS_AN_ACCOUNT_MOST) return refuse([`[too_many] ${owner.login} has ${ITEMS_AN_ACCOUNT_MOST} items in the Marketplace, which is the most one account may have.`]);
  const { app, problems, block: taken } = await newApp(seen, { community, blocked, contracts, github });
  if (taken) return reply('refused', ANSWERS.blocked(taken));
  if (problems) return refuse(problems);
  const { id, name, version } = app.versions.at(-1).manifest;
  return reply('added', ANSWERS.linked({ name, id, version }), { files: new Map([linkFile({ ...app, sender: author, issue: issue.number })]), log: [`Linked: ${id} ${version}, ${repository.name}`] });
}

// ---------------------------------------------------------------- the releases

const replaced = (version) => `[version_replaced] Version ${version} was published before, and its file is another one now. Homes refuse a file that was changed: make a new version instead.`;

/**
 * Looks at one linked app: its newest release, and the numbers of its
 * repository when there is something new. Returns `{ result, app, text, log
 * }`: `result` is `unchanged`, `taken`, `refused`, `paused`, `gone` or
 * `back`; `app` what its file holds from now on, when that changed; `text`
 * the answer for its author, when there is one. `asked` says that its author
 * asks for it now: a refusal is then said again.
 */
async function lookAtApp(app, { contracts, github, now, asked = false }) {
  const unchanged = { result: 'unchanged', log: [] };
  const pause = (code, line) => {
    if (app.paused?.code === code) return unchanged;
    return { result: 'paused', app: { ...app, paused: { code, since: now } }, text: ANSWERS.paused({ lines: [`- ${line}`] }), log: [`PAUSED: ${app.id}: ${code}: a maintainer looks at it`] };
  };
  const numbers = () => numbersOf(github, `/repos/${app.repository.name}`);
  const compared = (seen) => {
    if (seen.repository.owner !== app.repository.owner) return pause('owner_changed', `The repository ${app.repository.name} belongs to another account now.`);
    if (seen.repository.id !== app.repository.id) return pause('repository_changed', `The repository ${app.repository.name} is another one now, under the same name.`);
    return null;
  };

  if (app.paused?.code === 'repository_gone') {
    const seen = await numbers();
    if (!seen) return unchanged;
    const other = compared(seen);
    if (other) return other;
    const { paused: _, ...rest } = app;
    return { result: 'back', app: { ...rest, repository: seen.repository, owner: seen.owner }, text: ANSWERS.back(), log: [`Back: ${app.id}`] };
  }
  if (app.paused) return unchanged;

  const release = await readRelease(github, app.repository.name, { contracts });
  if (!release.found) {
    // No release to read: the repository is gone, or it has none at the moment.
    const seen = await numbers();
    if (!seen) return { result: 'gone', app: { ...app, paused: { code: 'repository_gone', since: now } }, text: ANSWERS.gone(), log: [`Gone: ${app.id}: ${app.repository.name}`] };
    return compared(seen) ?? unchanged;
  }
  const newest = app.versions.at(-1);
  const version = release.doc?.manifest.version;
  const sha256 = release.doc?.file.sha256;
  if (release.doc && version === newest.version && sha256 === newest.sha256) return unchanged;
  if (!asked && app.refused && app.refused.version === version && app.refused.sha256 === sha256) return unchanged;

  const seen = await numbers();
  if (!seen) return unchanged;
  const other = compared(seen);
  if (other) return other;
  const current = { ...app, repository: seen.repository, owner: seen.owner };
  const refuse = (problems) => ({
    result: 'refused',
    app: { ...current, refused: { ...(version === undefined ? {} : { version, sha256 }), codes: codesOf(problems) } },
    text: ANSWERS.releaseRefused({ lines: asLines(problems) }),
    log: [`Refused: ${app.id}: ${codesOf(problems).join(', ')}`],
  });
  if (release.problems.length) return refuse(release.problems);
  if (app.versions.some((v) => v.version === version)) {
    if (app.versions.some((v) => v.version === version && v.sha256 === sha256)) return refuse([`[version_older] The newest release is ${version}; ${newest.version} is in the Marketplace already. A new version has a higher number.`]);
    return refuse([replaced(version)]);
  }
  if (compareVersions(version, newest.version) < 0) return refuse([`[version_older] The newest release is ${version}; ${newest.version} is in the Marketplace already. A new version has a higher number.`]);
  const checked = await checkRelease(github, seen.repository.name, release.doc, { contracts, owner: seen.owner.login.toLowerCase(), id: app.id });
  if (checked.problems.length) return refuse(checked.problems);
  const { refused: _, ...rest } = current;
  return {
    result: 'taken',
    app: { ...rest, versions: [...app.versions, checked.version] },
    text: asked ? ANSWERS.linked({ name: checked.version.manifest.name, id: app.id, version, again: true }) : undefined,
    log: [`Taken: ${app.id} ${version}, after ${newest.version}`],
  };
}

/** The part of `list` a run looks at when it is longer than `most`: every part has its turn. */
const turn = (list, most, now) => {
  if (list.length <= most) return list;
  const parts = Math.ceil(list.length / most);
  const part = Math.floor(now / (6 * 3600)) % parts;
  return list.slice(part * most, (part + 1) * most);
};
/** The most apps, and the most accounts, one run asks GitHub about: a workflow's token has 1,000 questions an hour. */
export const APPS_A_RUN = 400;
export const ACCOUNTS_A_RUN = 400;

/**
 * Looks at every linked app and at every account that shared something, and
 * links the project's own apps, whose repositories are `ownApps`.
 * `resume` is an app whose updates a maintainer lets go on after the numbers
 * changed; `remove` an item or an app a maintainer takes out. `result` is
 * `changed` or `unchanged`.
 */
export async function handleReleases({ community, blocked, contracts, github, now, ownApps = [], resume, remove }) {
  const done = nothing('unchanged');
  const apps = new Map(community.apps);
  const keep = (app) => {
    apps.set(app.id, app);
    done.files.set(...linkFile(app));
  };
  // An app of the project's own has no form, and so no thread to answer in.
  const say = (issue, text) => {
    if (text !== undefined && issue !== undefined) done.answers.set(issue, text);
  };

  if (remove !== undefined) {
    const app = apps.get(remove);
    const author = community.authors.get(remove);
    const folder = community.items.some((f) => f.split(/[\\/]/).at(-1) === remove);
    if (isOfficial(remove) || !((app && !app.removed) || folder)) return { ...nothing('failed'), log: [`${remove} is no community item or app that is in the Marketplace`] };
    if (app) {
      const [place, bytes] = linkFile(app);
      done.files.set(place, documentBytes({ ...JSON.parse(bytes.toString('utf8')), removed: true }));
      apps.delete(remove);
    } else done.remove.push(remove);
    say((app ?? author).issue, ANSWERS.removed({ id: remove }));
    done.log.push(`Removed: ${remove}`);
  }
  if (resume !== undefined) {
    const app = apps.get(resume);
    const seen = app?.paused ? await numbersOf(github, `/repos/${app.repository.name}`) : null;
    const why = !app?.paused ? 'is no app whose updates are stopped' : !seen ? 'has no public repository now' : seen.owner.id !== app.owner.id ? 'belongs to another account now: remove it, and the new owner sends the form for an app of their own' : null;
    if (why) return { ...nothing('failed'), log: [`${resume} ${why}`] };
    const { paused: _, ...rest } = app;
    let next = { ...rest, repository: seen.repository, owner: seen.owner };
    if (seen.repository.id !== app.repository.id) {
      // The old versions' files went with the old repository: the list goes on with the first release of the new one.
      const looked = await lookAtApp(next, { contracts, github, now });
      if (looked.result !== 'taken') return { ...nothing('failed'), log: [`${resume} has no new release in its new repository, and the files of its old versions are gone: its owner makes a release higher than ${app.versions.at(-1).version}, and then you start this again`, ...looked.log] };
      next = { ...looked.app, versions: looked.app.versions.slice(-1) };
      done.log.push(...looked.log);
    }
    keep(next);
    say(app.issue, ANSWERS.resumed({ id: resume }));
    done.log.push(`Resumed: ${resume}`);
  }

  // Each account under the login it has now, or as gone.
  const here = new Set(community.items.map((f) => f.split(/[\\/]/).at(-1)).filter((id) => id !== remove));
  const accounts = [...new Set([...[...community.authors].filter(([id]) => here.has(id)).map(([, a]) => a.id), ...[...apps.values()].filter((a) => !a.removed).map((a) => a.owner.id)])].sort((a, b) => a - b);
  for (const number of turn(accounts, ACCOUNTS_A_RUN, now)) {
    const { status, doc } = await github.api(`/user/${number}`);
    if (status !== 404 && (status !== 200 || doc?.id !== number || !LOGIN.test(doc.login ?? ''))) continue;
    for (const [id, a] of community.authors) {
      if (a.id !== number || !here.has(id)) continue;
      const next = status === 404 ? { id: a.id, login: a.login, issue: a.issue, gone: true } : { id: a.id, login: doc.login, issue: a.issue };
      if (JSON.stringify(next) === JSON.stringify({ id: a.id, login: a.login, issue: a.issue, ...(a.gone ? { gone: true } : {}) })) continue;
      done.files.set(`authors/${id}.json`, documentBytes(next));
      done.log.push(status === 404 ? `Gone: the account ${number}, the author of ${id}` : `The author of ${id} is ${doc.login} now`);
    }
    if (status !== 200) continue;
    for (const app of apps.values()) {
      if (app.owner.id !== number || app.removed || app.paused || app.owner.login === doc.login) continue;
      const seen = await numbersOf(github, `/repositories/${app.repository.id}`);
      if (seen?.repository.id !== app.repository.id || seen.repository.owner !== app.repository.owner) continue;
      keep({ ...app, repository: seen.repository, owner: seen.owner });
      done.log.push(`The owner of ${app.id} is ${doc.login} now`);
    }
  }

  const listed = [...apps.values()].filter((app) => !app.removed && !blockOf(blocked, { id: app.id, repository: app.repository.name })).sort((a, b) => (a.id < b.id ? -1 : 1));
  for (const app of turn(listed, APPS_A_RUN, now)) {
    let looked;
    try {
      looked = await lookAtApp(app, { contracts, github, now });
    } catch (e) {
      // One repository that does not answer keeps no other app from its update.
      done.log.push(`Not looked at: ${app.id}: ${e.message}`);
      continue;
    }
    if (looked.app) keep(looked.app);
    say(app.issue, looked.text);
    done.log.push(...looked.log);
  }
  for (const name of ownApps) {
    if ([...apps.values()].some((app) => app.repository.name === name)) continue;
    try {
      const seen = await numbersOf(github, `/repos/${name}`);
      const { app, problems = ['its id is blocked'] } = seen?.repository.name === name ? await newApp(seen, { community: { ...community, apps }, blocked, contracts, github }) : { problems: ['there is no such public repository'] };
      if (app) keep(app);
      done.log.push(app ? `Linked: ${app.id} ${app.versions.at(-1).version}, ${name}` : `Not linked: ${name}: ${problems.join('; ')}`);
    } catch (e) {
      done.log.push(`Not looked at: ${name}: ${e.message}`);
    }
  }
  for (const app of apps.values()) if (app.paused && !app.removed && app.paused.code !== 'repository_gone') done.log.push(`Waits for a maintainer: ${app.id}: ${app.paused.code}, since ${new Date(app.paused.since * 1000).toISOString().slice(0, 10)}`);
  if (done.files.size || done.remove.length) done.result = 'changed';
  return done;
}
