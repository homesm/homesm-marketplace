// The files of this repository that say what the catalogue holds besides the
// items: publishers.json (the project's own publisher and the accounts that
// maintain this repository), apps.json (the project's own apps),
// withdrawn.json (the withdrawn versions) and blocked.json (the blocked items
// and repositories), and the list of item folders.
//
// Node's built-ins only: the build of the published folder reads this file.

import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseJson } from './json.mjs';
import { ACCOUNT_LOGIN } from './names.mjs';
import { BLOCKED_MOST, OFFICIAL_PREFIX, REASON_CHARACTERS_MOST, WITHDRAWN_MOST } from './policy.mjs';

/** A publisher's id, an item's id and a version, as HomeSM's manifest writes them. */
export const PUBLISHER = /^[a-z0-9][a-z0-9_-]{0,38}$/;
export const ITEM = /^[a-z0-9][a-z0-9_-]{0,38}\.[a-z][a-z0-9_]{0,63}$/;
export const VERSION = /^\d+\.\d+\.\d+(-[0-9A-Za-z.-]+)?$/;
/** A GitHub repository, <owner>/<name> in lower case, as the catalogue writes it. */
export const REPOSITORY_NAME = /^[a-z0-9](?:[a-z0-9-]{0,37}[a-z0-9])?\/[a-z0-9._-]{1,100}$/;

const read = (file, problems) => {
  if (!existsSync(file)) {
    problems.push('is missing');
    return undefined;
  }
  try {
    return parseJson(readFileSync(file));
  } catch (e) {
    problems.push(`cannot be read: ${e.message}`);
    return undefined;
  }
};

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/**
 * publishers.json: the one publisher whose items are official, and the
 * GitHub accounts that maintain this repository, each by its permanent
 * number and its login:
 *
 *   { "homesm": { "level": "official", "name": "HomeSM", "url": "https://home-sm.com",
 *                 "maintainers": [ { "id": 583231, "login": "octo-cat" } ] } }
 *
 * A pull request of anyone else is refused. An account listed here may be a
 * GitHub app's, such as the dependency bot's (dependabot[bot]), whose pull
 * requests change the packages and the workflows' actions. Everyone else is
 * an author of community items and is listed nowhere here: the robot takes an
 * author from the form's own account (lib/community.mjs).
 *
 * Returns `{ official, maintainers, problems }`: `official` is `{ id, name,
 * url }`, `maintainers` a list of `{ id, login }`.
 */
export function readPublishers(root) {
  const problems = [];
  const none = { official: { id: OFFICIAL_PREFIX, name: 'HomeSM', url: 'https://home-sm.com' }, maintainers: [], problems };
  const doc = read(join(root, 'publishers.json'), problems);
  if (doc === undefined) return none;
  const shape = `must be { "${OFFICIAL_PREFIX}": { "level": "official", "name", "url", "maintainers": [ { "id", "login" } ] } } and nothing else`;
  const entry = isObject(doc) ? doc[OFFICIAL_PREFIX] : undefined;
  if (!isObject(doc) || Object.keys(doc).join() !== OFFICIAL_PREFIX || !isObject(entry) || Object.keys(entry).sort().join() !== 'level,maintainers,name,url') {
    problems.push(shape);
    return none;
  }
  if (entry.level !== 'official') problems.push('level must be "official": this file lists the project\'s own publisher only');
  if (typeof entry.name !== 'string' || entry.name === '' || entry.name.length > 40) problems.push('name must be the name the label shows, at most 40 characters');
  if (typeof entry.url !== 'string' || !/^https:\/\/[^\s]+$/.test(entry.url)) problems.push('url must be an https:// address');
  const maintainers = [];
  if (!Array.isArray(entry.maintainers)) problems.push('maintainers must be a list of { "id", "login" }');
  else {
    const seen = new Set();
    entry.maintainers.forEach((m, i) => {
      if (!isObject(m) || Object.keys(m).sort().join() !== 'id,login' || !Number.isSafeInteger(m.id) || m.id < 1 || typeof m.login !== 'string' || !ACCOUNT_LOGIN.test(m.login)) {
        problems.push(`maintainers/${i}: must be { "id": <the GitHub account's number>, "login": "<its login>" }`);
      } else if (seen.has(m.id)) problems.push(`maintainers/${i}: the account ${m.id} is listed twice`);
      else {
        seen.add(m.id);
        maintainers.push({ id: m.id, login: m.login });
      }
    });
  }
  if (problems.length) return { ...none, problems };
  return { official: { id: OFFICIAL_PREFIX, name: entry.name, url: entry.url }, maintainers, problems };
}

/**
 * apps.json: the repositories of the project's own apps, each
 * "homesm/<name>" in lower case. The robot takes their releases as everyone's,
 * and the catalogue lists them as official. Returns `{ ownApps, problems }`.
 */
export function readOwnApps(root) {
  const problems = [];
  const doc = read(join(root, 'apps.json'), problems) ?? [];
  if (!Array.isArray(doc) || !doc.every((name) => typeof name === 'string' && REPOSITORY_NAME.test(name) && name.startsWith(`${OFFICIAL_PREFIX}/`))) problems.push(`must be a list of repositories, each "${OFFICIAL_PREFIX}/<name>" in lower case`);
  return { ownApps: problems.length ? [] : doc, problems };
}

/**
 * The withdrawn versions, in order: by id, then by version. An entry is
 *
 *   { "id": "<publisher>.<name>", "version": "1.0.1", "reason": "Why, in English, in a sentence." }
 *
 * and the catalogue carries it as it is. Returns `{ withdrawn, problems }`.
 */
export function readWithdrawn(root) {
  const problems = [];
  const doc = read(join(root, 'withdrawn.json'), problems);
  if (doc === undefined) return { withdrawn: [], problems };
  if (!Array.isArray(doc)) {
    problems.push('must be a list of { "id", "version", "reason" }');
    return { withdrawn: [], problems };
  }
  if (doc.length > WITHDRAWN_MOST) problems.push(`holds ${doc.length} versions; a catalogue carries at most ${WITHDRAWN_MOST}`);
  const seen = new Set();
  const withdrawn = [];
  doc.forEach((entry, i) => {
    if (!isObject(entry) || Object.keys(entry).sort().join() !== 'id,reason,version') {
      problems.push(`/${i}: must be { "id", "version", "reason" } and nothing else`);
      return;
    }
    if (typeof entry.id !== 'string' || !ITEM.test(entry.id)) problems.push(`/${i}: ${entry.id} is not an item id`);
    else if (typeof entry.version !== 'string' || entry.version.length > 64 || !VERSION.test(entry.version)) problems.push(`/${i}: ${entry.version} is not a version`);
    else if (typeof entry.reason !== 'string' || entry.reason.trim() === '' || [...entry.reason].length > REASON_CHARACTERS_MOST) {
      problems.push(`/${i}: the reason is a sentence of at most ${REASON_CHARACTERS_MOST} characters`);
    } else if (seen.has(`${entry.id} ${entry.version}`)) problems.push(`/${i}: ${entry.id} ${entry.version} is listed twice`);
    else {
      seen.add(`${entry.id} ${entry.version}`);
      withdrawn.push({ id: entry.id, version: entry.version, reason: entry.reason });
    }
  });
  const order = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : a.version < b.version ? -1 : a.version > b.version ? 1 : 0);
  withdrawn.sort(order);
  return { withdrawn, problems };
}

/**
 * The blocked items and repositories, in order. No version of one is ever
 * offered again, and a home stops an app it blocks. An entry is
 *
 *   { "id": "<publisher>.<name>", "reason": "Why, in English, in a sentence." }
 *   { "repository": "<owner>/<name>", "reason": "…" }        in lower case
 *
 * or has both, and the catalogue carries it as it is. Returns `{ blocked,
 * problems }`.
 */
export function readBlocked(root) {
  const problems = [];
  const doc = read(join(root, 'blocked.json'), problems);
  if (doc === undefined) return { blocked: [], problems };
  if (!Array.isArray(doc)) {
    problems.push('must be a list of { "id" or "repository", "reason" }');
    return { blocked: [], problems };
  }
  if (doc.length > BLOCKED_MOST) problems.push(`holds ${doc.length} entries; a catalogue carries at most ${BLOCKED_MOST}`);
  const seen = new Set();
  const blocked = [];
  doc.forEach((entry, i) => {
    const keys = isObject(entry) ? Object.keys(entry).sort().join() : '';
    if (!['id,reason', 'reason,repository', 'id,reason,repository'].includes(keys)) {
      problems.push(`/${i}: must be { "id" or "repository", "reason" } and nothing else`);
      return;
    }
    const key = `${entry.id ?? ''} ${entry.repository ?? ''}`;
    if (entry.id !== undefined && (typeof entry.id !== 'string' || !ITEM.test(entry.id))) problems.push(`/${i}: ${entry.id} is not an item id`);
    else if (entry.repository !== undefined && (typeof entry.repository !== 'string' || !REPOSITORY_NAME.test(entry.repository))) problems.push(`/${i}: ${entry.repository} is not a repository, <owner>/<name> in lower case`);
    else if (typeof entry.reason !== 'string' || entry.reason.trim() === '' || [...entry.reason].length > REASON_CHARACTERS_MOST) problems.push(`/${i}: the reason is a sentence of at most ${REASON_CHARACTERS_MOST} characters`);
    else if (seen.has(key)) problems.push(`/${i}: ${key.trim()} is listed twice`);
    else {
      seen.add(key);
      blocked.push({ ...(entry.id === undefined ? {} : { id: entry.id }), ...(entry.repository === undefined ? {} : { repository: entry.repository }), reason: entry.reason });
    }
  });
  const key = (b) => `${b.id ?? ''} ${b.repository ?? ''}`;
  blocked.sort((a, b) => (key(a) < key(b) ? -1 : key(a) > key(b) ? 1 : 0));
  return { blocked, problems };
}

/** The entry of `blocked` that blocks an item or its repository, or undefined. */
export const blockOf = (blocked, { id, repository }) => blocked.find((b) => (id !== undefined && b.id === id) || (repository !== undefined && b.repository === repository));

/** The item folders, by name. Anything else under items/ is a problem. */
export function listItems(root) {
  const dir = join(root, 'items');
  const problems = [];
  const folders = [];
  if (!existsSync(dir)) return { folders, problems };
  for (const name of readdirSync(dir).sort()) {
    const path = join(dir, name);
    if (lstatSync(path).isDirectory()) folders.push(path);
    else problems.push(`items/${name}: items/ holds one folder per item and nothing else`);
  }
  return { folders, problems };
}
