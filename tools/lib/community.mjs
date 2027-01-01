// What the community shared, on the branch `community`: the robot writes it,
// and everything here reads it as data. No tool, no workflow and no document
// is on that branch.
//
//   items/<id>/<file>    a data item's one file, the exact bytes its author sent
//   authors/<id>.json    who shared it: { "id": 583231, "login": "Octo-Cat", "issue": 12 },
//                        with "gone": true while the account is not on GitHub.
//                        It stays when the item leaves, so an id is never
//                        anyone else's
//   apps/<id>.json       the link of an app, and the versions the robot checked:
//     { "id", "repository": { "name", "id", "owner" }, "owner": { "id", "login" },
//       "sender": { "id", "login" }, "issue", "versions": [ { "version", "sha256",
//       "size", "manifest" } ], "paused"?: { "code", "since" }, "refused"?: {
//       "version", "sha256", "codes" }, "removed"?: true }
//
// `versions` are the oldest first, at most VERSIONS_MOST; `paused` stops the
// updates until a maintainer resumes them; `refused` is the newest release
// that did not pass, so that its author is told once. An app of the project's
// own has no `sender` and no `issue`: apps.json of the branch main links it.
//
// Node's built-ins only.

import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { parseJson } from './json.mjs';
import { LOGIN } from './names.mjs';
import { OFFICIAL_PREFIX, VERSIONS_MOST } from './policy.mjs';
import { ITEM, REPOSITORY_NAME, VERSION, listItems } from './repo.mjs';

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const isNumber = (n) => Number.isSafeInteger(n) && n >= 1;
const isAccount = (a) => isObject(a) && isNumber(a.id) && typeof a.login === 'string' && LOGIN.test(a.login);
const only = (doc, names) => Object.keys(doc).every((key) => names.includes(key));
const SHA256 = /^[0-9a-f]{64}$/;

/** Why updates of an app wait, by the code its file holds. */
export const PAUSES = ['owner_changed', 'repository_changed', 'repository_gone'];

/** The places the robot writes on the branch, and nothing else. */
export const COMMUNITY_PLACE = /^(items\/([a-z0-9][a-z0-9_-]{0,38}\.[a-z][a-z0-9_]{0,63})\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,199}|(?:authors|apps)\/([a-z0-9][a-z0-9_-]{0,38}\.[a-z][a-z0-9_]{0,63})\.json)$/;

/** The bytes of one of the branch's JSON files. */
export const documentBytes = (doc) => Buffer.from(`${JSON.stringify(doc, null, 2)}\n`, 'utf8');

export const emptyCommunity = () => ({ items: [], authors: new Map(), apps: new Map(), problems: [] });

const isAuthorFile = (doc) => isAccount(doc) && isNumber(doc.issue) && (doc.gone === undefined || doc.gone === true) && only(doc, ['id', 'login', 'issue', 'gone']);

const isAppFile = (doc, id) =>
  isObject(doc) &&
  only(doc, ['id', 'repository', 'owner', 'sender', 'issue', 'versions', 'paused', 'refused', 'removed']) &&
  doc.id === id &&
  isObject(doc.repository) &&
  typeof doc.repository.name === 'string' &&
  REPOSITORY_NAME.test(doc.repository.name) &&
  isNumber(doc.repository.id) &&
  isNumber(doc.repository.owner) &&
  isAccount(doc.owner) &&
  doc.owner.id === doc.repository.owner &&
  (id.startsWith(`${OFFICIAL_PREFIX}.`) ? doc.sender === undefined && doc.issue === undefined : isAccount(doc.sender) && isNumber(doc.issue)) &&
  Array.isArray(doc.versions) &&
  doc.versions.length >= 1 &&
  doc.versions.length <= VERSIONS_MOST &&
  doc.versions.every((v) => isObject(v) && typeof v.version === 'string' && VERSION.test(v.version) && typeof v.sha256 === 'string' && SHA256.test(v.sha256) && isNumber(v.size) && isObject(v.manifest) && v.manifest.id === id && v.manifest.version === v.version) &&
  (doc.paused === undefined || (isObject(doc.paused) && PAUSES.includes(doc.paused.code) && Number.isSafeInteger(doc.paused.since))) &&
  (doc.refused === undefined || (isObject(doc.refused) && Array.isArray(doc.refused.codes))) &&
  (doc.removed === undefined || doc.removed === true);

/**
 * Reads the branch's content in `dir`; no folder is a branch that does not
 * exist yet. Returns `{ items, authors, apps, problems }`: `items` the item
 * folders, `authors` and `apps` each a Map by item id. What is not as the
 * robot writes it is a problem and is left out: one bad file never hides the
 * others.
 */
export function readCommunity(dir) {
  const community = emptyCommunity();
  if (dir === undefined || !existsSync(dir)) return community;
  const { problems } = community;
  for (const name of readdirSync(dir)) if (!['.git', 'items', 'authors', 'apps'].includes(name)) problems.push(`${name}: the branch holds items/, authors/ and apps/ and nothing else`);
  for (const [folder, map, shaped] of [
    ['authors', community.authors, isAuthorFile],
    ['apps', community.apps, isAppFile],
  ]) {
    if (!existsSync(join(dir, folder))) continue;
    for (const name of readdirSync(join(dir, folder)).sort()) {
      const id = name.replace(/\.json$/, '');
      const path = join(dir, folder, name);
      let doc;
      try {
        if (!lstatSync(path).isFile() || `${id}.json` !== name || !ITEM.test(id)) throw new Error('is not <item id>.json');
        doc = parseJson(readFileSync(path));
        if (!shaped(doc, id)) throw new Error('is not as the robot writes it');
      } catch (e) {
        problems.push(`${folder}/${name}: ${e.message}`);
        continue;
      }
      map.set(id, doc);
    }
  }
  const listed = listItems(dir);
  problems.push(...listed.problems);
  for (const folder of listed.folders) {
    const id = folder.split(/[\\/]/).at(-1);
    if (!ITEM.test(id) || id.split('.')[0] === OFFICIAL_PREFIX) problems.push(`items/${id}: is not a community item's folder`);
    else if (!community.authors.has(id)) problems.push(`items/${id}: nothing says who shared it (authors/${id}.json)`);
    else community.items.push(folder);
  }
  return community;
}

/** The ids of an account's items and apps that are here, by its number. */
export const itemsOf = (community, account) => [
  ...community.items.map((folder) => folder.split(/[\\/]/).at(-1)).filter((id) => community.authors.get(id).id === account),
  ...[...community.apps.values()].filter((app) => app.owner.id === account && !app.removed).map((app) => app.id),
];
