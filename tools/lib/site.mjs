// The published folder: exactly what the branch `published` holds and homes read.
//
//   catalogue.json                              the catalogue, a plain file: the data items,
//                                               the apps, the withdrawn versions and what
//                                               is blocked
//   items/<id>/<version>/<id>-<version>.tar     every data item's file; an app's is in its
//                                               author's own repository
//   record.json                                 the record of everything ever published
//                                               (lib/record.mjs); homes do not read it
//
// and nothing else: no page. A card, which is a stranger's HTML, is in the
// folder only inside its item's file.
//
// buildSite makes the folder from the project's own items (the branch main),
// what the community shared (the branch community) and the folder published
// before. It asks no service for anything: the same contents, folder and
// settings give the same bytes.
//
// A home fetches the catalogue first and an item's file later, and GitHub
// keeps a file it handed out for up to five minutes. So the file of the
// version before stays beside the one on offer: a home with the catalogue of
// a moment ago finds the file it names. A file that is gone, because its
// version is withdrawn or its item left, is a plain 404, at which a home reads
// the catalogue again.
//
// A problem of the project's own items or lists stops the build. A problem of
// a community item leaves that item out, with a line that says so: nobody's
// item keeps everyone else's from the homes.

import { within } from './codes.mjs';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { emptyCommunity, readCommunity } from './community.mjs';
import { isOfficial, readItem } from './item.mjs';
import { baseProblem, fileAddress, releaseAddress, sitePlace } from './layout.mjs';
import { isLabelName } from './names.mjs';
import {
  ADDRESS_CHARACTERS_MOST,
  CATALOGUE_BASE,
  CATALOGUE_FILE,
  CATALOGUE_ITEMS_MOST,
  CATALOGUE_MAX_BYTES,
  OFFICIAL_PREFIX,
  RECORD_FILE,
} from './policy.mjs';
import { planItem, readRecord } from './record.mjs';
import { blockOf, listItems, readBlocked, readOwnApps, readPublishers, readWithdrawn } from './repo.mjs';

/** What is wrong with the settings of a build, as a list. */
export function settingProblems({ base, issued }) {
  const problems = [];
  const wrongBase = baseProblem(base);
  if (wrongBase) problems.push(`the base address ${JSON.stringify(base)} ${wrongBase}`);
  if (!Number.isSafeInteger(issued) || issued < 0) problems.push('issued must be a whole number of seconds since 1970');
  return problems;
}

/** Which descriptions, recipes and cards are in which item, so that none is in two. */
const holdings = () => {
  const descriptions = new Map();
  const recipes = new Map();
  const cards = new Map();
  return {
    /** What `item` holds that another item holds already. */
    twice: (item) => [
      ...item.descriptions.filter((d) => descriptions.has(d)).map((d) => `[id_in_other_item] the device description ${d} is also in items/${descriptions.get(d)}`),
      ...item.recipes.filter((r) => recipes.has(r)).map((r) => `[id_in_other_item] the recipe ${r} is also in items/${recipes.get(r)}`),
      ...item.cards.filter((c) => cards.has(c)).map((c) => `[id_in_other_item] the card ${c} is also in items/${cards.get(c)}`),
    ],
    take: (item) => {
      for (const d of item.descriptions) descriptions.set(d, item.id);
      for (const r of item.recipes) recipes.set(r, item.id);
      for (const c of item.cards) cards.set(c, item.id);
    },
  };
};

/**
 * The project's own items and lists of the repository at `root`, read and
 * checked. A device description's id is in one item only, and so are a
 * recipe's and a card's; an item of anyone else is not on this branch.
 *
 * Returns `{ items, problems, publishers, ownApps, withdrawn, blocked, held }`:
 * `problems` every problem with the place it is in, `held` what the items
 * hold, for the community's items to be compared with.
 */
export function readAll({ root, contracts }) {
  const problems = [];
  const publishers = readPublishers(root);
  for (const p of publishers.problems) problems.push(`publishers.json: ${p}`);
  const { ownApps, problems: ownAppsProblems } = readOwnApps(root);
  for (const p of ownAppsProblems) problems.push(`apps.json: ${p}`);
  const { withdrawn, problems: withdrawnProblems } = readWithdrawn(root);
  for (const p of withdrawnProblems) problems.push(`withdrawn.json: ${p}`);
  const { blocked, problems: blockedProblems } = readBlocked(root);
  for (const p of blockedProblems) problems.push(`blocked.json: ${p}`);
  const listed = listItems(root);
  problems.push(...listed.problems);
  const held = holdings();
  const items = [];
  for (const folder of listed.folders) {
    const item = readItem(folder, { contracts });
    if (!item.official) item.problems.push(`[community_item] the branch main holds the project's own items (${OFFICIAL_PREFIX}.*); everyone else's come by the form and are on the branch community`);
    item.problems.push(...held.twice(item));
    held.take(item);
    for (const p of item.problems) problems.push(within(`items/${item.id}`, p));
    items.push(item);
  }
  if (items.length > CATALOGUE_ITEMS_MOST) problems.push(`${items.length} items; a catalogue holds at most ${CATALOGUE_ITEMS_MOST}`);
  return { items, problems, publishers, ownApps, withdrawn, blocked, held };
}

/** Who a community item's label names: the account as the catalogue carries it. */
export const authorOf = (account) => ({ name: account.login, login: account.login, id: account.id });

const byId = (a, b) => (a.manifest.id < b.manifest.id ? -1 : a.manifest.id > b.manifest.id ? 1 : 0);

/**
 * Builds the published folder `out`, which is emptied first, from the
 * repository at `root` and the branch community's content in `community`
 * (left out when that branch does not exist).
 *
 * `published` is the folder published before, for its record and its items'
 * files; it is left out when nothing was published yet, and a folder that is
 * given holds its record. `base` is the address homes read the folder at,
 * `issued` the time the catalogue is made.
 *
 * Returns `{ problems, leftOut, items, apps, withdrawn, blocked, files,
 * changes }`: `items` and `apps` count the data items and the apps on offer,
 * `leftOut` says which community items are not in the catalogue and why,
 * `changes` what this build publishes that the record did not hold. Nothing
 * of `out` is touched when there is a problem.
 */
export function buildSite({ root, community: communityDir, contracts, published, out, base = CATALOGUE_BASE, issued }) {
  const none = (problems) => ({ problems, leftOut: [], items: 0, apps: 0, withdrawn: 0, blocked: 0, files: [], changes: [] });
  const settings = settingProblems({ base, issued });
  if (settings.length) return none(settings);
  const all = readAll({ root, contracts });
  const problems = [...all.problems];
  const read = readRecord(published, { must: published !== undefined });
  problems.push(...read.problems);
  const { record } = read;
  const community = communityDir === undefined ? emptyCommunity() : readCommunity(communityDir);
  // What was shared is never taken for "nothing was shared": without the branch every community item would leave the homes' list.
  if (communityDir === undefined && Object.entries(record.items).some(([id, entry]) => (!isOfficial(id) || entry.app) && entry.removed === undefined)) {
    problems.push('the record holds community items, and the content of the branch community was not given (--community)');
  }
  if (problems.length) return none(problems);

  const leftOut = [...community.problems];
  const files = [];
  const changes = [];
  const offered = new Set();
  const isWithdrawn = (id, version) => all.withdrawn.some((w) => w.id === id && w.version === version);

  /** A data item as the catalogue carries it: `{ entry, archive, plan }`, or `{ problem }`. */
  const dataEntry = (item, known, { publisher, author }) => {
    const plan = planItem(item, known, publisher);
    if (plan.problem) return { problem: plan.problem };
    const [wrong] = contracts.manifest(plan.manifest);
    if (wrong) return { problem: `the manifest made for it does not fit HomeSM's schema: ${wrong}` };
    if (isWithdrawn(item.id, plan.version)) return { problem: `its files are those of version ${plan.version}, which is withdrawn (withdrawn.json); change them, or remove the item` };
    const url = fileAddress(base, item.id, plan.version);
    if (url.length > ADDRESS_CHARACTERS_MOST) return { problem: `its file's address is ${url.length} characters; an address is at most ${ADDRESS_CHARACTERS_MOST}` };
    const entry = { level: item.official ? 'official' : 'community', author };
    if (item.meta.testedWith !== undefined) entry.tested_with = item.meta.testedWith;
    entry.manifest = plan.manifest;
    entry.versions = [{ version: plan.version, homesm: plan.manifest.homesm, url, sha256: plan.sha256, size: plan.size }];
    return { entry, plan };
  };
  /** Writes into the record that an item is on offer, with the versions given, the oldest first. */
  const publish = (id, versions, { author, app } = {}) => {
    const known = record.items[id];
    const kept = known ?? { versions: [] };
    if (author) kept.author = { id: author.id, login: author.login };
    if (app) kept.app = true;
    const before = kept.versions.at(-1)?.version;
    for (const v of versions) if (!kept.versions.some((k) => k.version === v.version)) kept.versions.push({ version: v.version, sha256: v.sha256, size: v.size, issued });
    const last = kept.versions.at(-1).version;
    if (last !== before) changes.push(before === undefined ? `${id} ${last}, a new ${app ? 'app' : 'item'}` : `${id} ${last}, after ${before}`);
    else if (kept.removed !== undefined) changes.push(`${id} ${last} is back`);
    delete kept.removed;
    record.items[id] = kept;
    offered.add(id);
  };

  /** A data item that is on offer: its file, and the one of the version before. */
  const keep = (id, plan) => {
    files.push({ place: sitePlace(id, plan.version), bytes: plan.archive });
    const before = record.items[id].versions.at(-2)?.version;
    if (before === undefined || published === undefined || isWithdrawn(id, before)) return;
    const place = sitePlace(id, before);
    if (existsSync(join(published, place))) files.push({ place, bytes: readFileSync(join(published, place)) });
  };

  // The project's own items.
  const own = [];
  for (const item of all.items) {
    const { official } = all.publishers;
    const made = dataEntry(item, record.items[item.id], { publisher: { name: official.name, url: official.url }, author: { name: official.name } });
    if (made.problem) problems.push(`items/${item.id}: ${made.problem}`);
    else if (blockOf(all.blocked, { id: item.id })) problems.push(`items/${item.id}: is blocked (blocked.json) and still here; remove the item`);
    else {
      own.push(made.entry);
      publish(item.id, [made.plan]);
      keep(item.id, made.plan);
    }
  }
  if (problems.length) return none(problems);

  // The community's, and the project's own apps: who was here first comes first, so that a newcomer never takes a place or an id from someone.
  const since = (id) => record.items[id]?.versions[0].issued ?? Number.MAX_SAFE_INTEGER;
  const candidates = [
    ...community.items.map((folder) => ({ id: folder.split(/[\\/]/).at(-1), folder, account: undefined })).map((c) => ({ ...c, account: community.authors.get(c.id) })),
    ...[...community.apps.values()].filter((app) => !app.removed).map((app) => ({ id: app.id, app, account: app.owner })),
  ].sort((a, b) => since(a.id) - since(b.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0) || (a.app ? 1 : -1));
  const data = [...own];
  const apps = [];
  let room = CATALOGUE_MAX_BYTES - 1024 - Buffer.byteLength(JSON.stringify({ items: own, withdrawn: all.withdrawn, blocked: all.blocked }));
  for (const { id, folder, app, account } of candidates) {
    const shown = app ? `apps/${id}` : `items/${id}`;
    // An app of the project's own, which is on offer by the branch main's list and not by its file here alone.
    const official = isOfficial(id);
    const leave = (why) => leftOut.push(within(shown, why));
    const known = record.items[id];
    const block = blockOf(all.blocked, { id, repository: app?.repository.name });
    if (block) leave(`[blocked] ${block.reason}`);
    else if (offered.has(id)) leave('[id_taken] another item has this id');
    else if (known?.author && known.author.id !== account.id) leave(`[not_the_author] its author is the account ${known.author.id} (${known.author.login}), not ${account.id} (${account.login})`);
    else if (account.gone) leave(`[author_gone] the account ${account.id} (last known as ${account.login}) is not on GitHub`);
    else if (official && !all.ownApps.includes(app.repository.name)) leave(`[not_listed] ${app.repository.name} is not in apps.json`);
    else if (!official && !isLabelName(account.login)) leave(`[login_reserved] no label may show the name ${JSON.stringify(account.login)}`);
    else if (app?.paused?.code === 'repository_gone') leave(`[repository_gone] ${app.repository.name} is not on GitHub, or is not public`);
    else {
      let entry;
      let plan;
      let versions;
      if (app) {
        const good = app.versions.filter((v) => !isWithdrawn(id, v.version));
        if (good.length === 0) {
          leave('[withdrawn] every version of it is withdrawn');
          continue;
        }
        const [wrong] = contracts.manifest(good.at(-1).manifest);
        if (wrong) {
          leave(`[manifest] its manifest does not fit HomeSM's schema: ${wrong}`);
          continue;
        }
        entry = {
          level: official ? 'official' : 'community',
          author: official ? { name: all.publishers.official.name } : authorOf(account),
          repository: app.repository,
          manifest: good.at(-1).manifest,
          versions: good.toReversed().map((v) => ({ version: v.version, homesm: v.manifest.homesm, url: releaseAddress(app.repository.name, v.version), sha256: v.sha256, size: v.size })),
        };
        versions = app.versions;
      } else {
        const item = readItem(folder, { contracts });
        const wrong = [...item.problems, ...all.held.twice(item)];
        if (!wrong.length && !['device_descriptions', 'recipe', 'card', 'page'].includes(item.kind)) wrong.push('[item_kind] is no device description, no recipe, no card and no page');
        const made = wrong.length ? { problem: wrong.join('; ') } : dataEntry(item, known, { publisher: { name: account.login, url: `https://github.com/${account.login}` }, author: authorOf(account) });
        if (made.problem) {
          leave(made.problem);
          continue;
        }
        all.held.take(item);
        ({ entry, plan } = made);
        versions = [plan];
      }
      const size = Buffer.byteLength(JSON.stringify(entry)) + 1;
      if (size > room || data.length + apps.length >= CATALOGUE_ITEMS_MOST) {
        leave('[catalogue_full] the catalogue has no room for it');
        continue;
      }
      room -= size;
      (app ? apps : data).push(entry);
      publish(id, versions, { author: official ? undefined : account, app: app !== undefined });
      if (plan) keep(id, plan);
    }
  }

  // An item that is not on offer stays in the record: its id is taken.
  for (const [id, entry] of Object.entries(record.items)) {
    if (!offered.has(id) && entry.removed === undefined) {
      entry.removed = issued;
      changes.push(`${id} is removed`);
    }
  }
  // A withdrawn version is one that was published, or one of an app the robot took: it can be withdrawn before it is published.
  for (const w of all.withdrawn) {
    const known = [...(record.items[w.id]?.versions ?? []), ...(community.apps.get(w.id)?.versions ?? [])];
    if (!known.some((v) => v.version === w.version)) problems.push(`withdrawn.json: ${w.id} ${w.version} was never published`);
  }
  if (problems.length) return none(problems);

  const document = { kind: 'catalogue', issued, items: [...data, ...apps].sort(byId), withdrawn: all.withdrawn, ...(all.blocked.length ? { blocked: all.blocked } : {}) };
  for (const p of contracts.catalogue(document)) problems.push(`the catalogue does not fit HomeSM's schema: ${p}`);
  const catalogue = Buffer.from(`${JSON.stringify(document)}\n`, 'utf8');
  if (catalogue.length > CATALOGUE_MAX_BYTES) problems.push(`the catalogue is ${catalogue.length} bytes; at most ${CATALOGUE_MAX_BYTES}`);
  if (problems.length) return none(problems);

  const sorted = { format: 1, items: Object.fromEntries(Object.entries(record.items).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) };
  rmSync(out, { recursive: true, force: true });
  mkdirSync(out, { recursive: true });
  writeFileSync(join(out, CATALOGUE_FILE), catalogue);
  writeFileSync(join(out, RECORD_FILE), `${JSON.stringify(sorted, null, 1)}\n`);
  for (const file of files) {
    const to = join(out, ...file.place.split('/'));
    mkdirSync(dirname(to), { recursive: true });
    writeFileSync(to, file.bytes);
  }
  return { problems, leftOut, items: data.length, apps: apps.length, withdrawn: all.withdrawn.length, blocked: all.blocked.length, files: files.map((f) => f.place), changes };
}
