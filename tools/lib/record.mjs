// The record of everything this repository ever published, and what the
// build makes of an item with it: its manifest, its version and its file.
//
// The record is the file record.json of the published folder, kept on the
// branch that folder is pushed to. Homes never read it. It says, for every
// item id that was ever published:
//
//   "<id>": {
//     "author": { "id": 583231, "login": "octo-cat" },   a community item's author: the GitHub
//                                                        account that shared it, by its permanent
//                                                        number, and its login; for an app the
//                                                        owner of its repository; the project's
//                                                        own items and apps have none
//     "versions": [                                      every version ever published, oldest first
//       { "version": "1.0.0", "sha256": "…", "size": 2560, "issued": 1790000000 }
//     ],
//     "app": true                                        for an app, whose versions its author
//                                                        numbers and whose files are not here
//     "removed": 1790500000                              when it left the catalogue
//   }
//
// From it the build numbers the versions of data items, and nobody types one:
//
// - a new item is version 1.0.0;
// - an item whose file would be, byte for byte, the file of its last
//   version keeps that version;
// - any other is the next version: the last number, one higher. A version
//   never goes back and is never published twice with other bytes;
// - an id that was published stays taken when the item leaves: it comes back
//   only for its own author, and its versions go on.
//
// Node's built-ins only.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { itemArchive, sha256 } from './archive.mjs';
import { parseJson } from './json.mjs';
import { LOGIN } from './names.mjs';
import { COMMUNITY_BRANCH, DATA_ITEM_FILE_MAX_BYTES, FIRST_VERSION, LICENCE, OFFICIAL_PREFIX, RECORD_FILE, REPOSITORY } from './policy.mjs';
import { ITEM, VERSION } from './repo.mjs';

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const SHA256 = /^[0-9a-f]{64}$/;

export const emptyRecord = () => ({ format: 1, items: {} });

/** Whether `author` is an account as the record keeps one. */
export const isAccount = (author) => isObject(author) && Number.isSafeInteger(author.id) && author.id >= 1 && typeof author.login === 'string' && LOGIN.test(author.login);

/**
 * Reads the record of the published folder `dir`. No folder is the state
 * before the first publishing: an empty record. A folder that is given holds
 * its record when `must` says so: a folder without one is then a problem,
 * never taken for "nothing was published", because a build from an empty
 * record numbers every item anew and names its authors anew. Returns `{
 * record, problems }`.
 */
export function readRecord(dir, { must = false } = {}) {
  const problems = [];
  const file = dir === undefined ? undefined : join(dir, RECORD_FILE);
  if (file !== undefined && must && !existsSync(file)) {
    return { record: emptyRecord(), problems: [`${RECORD_FILE}: the folder published before holds none; without it nothing says which versions and authors were published`] };
  }
  if (file === undefined || !existsSync(file)) return { record: emptyRecord(), problems };
  let doc;
  try {
    doc = parseJson(readFileSync(file));
  } catch (e) {
    return { record: emptyRecord(), problems: [`${RECORD_FILE}: cannot be read: ${e.message}`] };
  }
  if (!isObject(doc) || doc.format !== 1 || !isObject(doc.items)) return { record: emptyRecord(), problems: [`${RECORD_FILE}: must be { "format": 1, "items": { ... } }`] };
  for (const [id, entry] of Object.entries(doc.items)) {
    const versions = isObject(entry) && Array.isArray(entry.versions) ? entry.versions : null;
    const shaped =
      ITEM.test(id) &&
      versions !== null &&
      versions.length >= 1 &&
      versions.every((v) => isObject(v) && typeof v.version === 'string' && VERSION.test(v.version) && typeof v.sha256 === 'string' && SHA256.test(v.sha256) && Number.isSafeInteger(v.size) && Number.isSafeInteger(v.issued)) &&
      (entry.author === undefined || isAccount(entry.author)) &&
      (entry.app === undefined || entry.app === true) &&
      (entry.removed === undefined || Number.isSafeInteger(entry.removed));
    if (!shaped) problems.push(`${RECORD_FILE}: the entry of ${id} is not one this build wrote`);
  }
  return { record: problems.length ? emptyRecord() : doc, problems };
}

/** The version after `version`: its last number, one higher. */
export function nextVersion(version) {
  const [major, minor, patch] = version.split('-')[0].split('.').map(Number);
  return `${major}.${minor}.${patch + 1}`;
}

/**
 * The manifest the build writes for an item (HomeSM's
 * manifest.schema.json): `item` as lib/item.mjs read it, `version`, and
 * who the label names: `{ name, url }`.
 */
export function makeManifest(item, version, publisher) {
  const manifest = { format: 1, id: item.id, name: item.meta.name };
  if (item.meta.summary !== undefined) manifest.summary = item.meta.summary;
  manifest.version = version;
  manifest.item = item.kind;
  manifest.publisher = { id: item.id.split('.')[0], name: publisher.name, url: publisher.url, support: `${REPOSITORY}/issues` };
  manifest.licence = LICENCE;
  const branch = item.id.split('.')[0] === OFFICIAL_PREFIX ? 'main' : COMMUNITY_BRANCH;
  manifest.source = `${REPOSITORY}/tree/${branch}/items/${item.id}`;
  manifest.homesm = item.meta.homesm;
  if (item.meta.languages !== undefined) manifest.languages = item.meta.languages;
  manifest.files = item.files.map((file) => ({ path: file.path, sha256: file.sha256 }));
  if (item.card !== undefined) manifest.card = item.card;
  if (item.meta.replaces !== undefined) manifest.replaces = item.meta.replaces;
  return manifest;
}

/**
 * What publishing an item gives: its version, its manifest and its file.
 *
 * `entry` is the record's entry of the item, or undefined for a new one;
 * `publisher` who the label names. Returns `{ version, changed, manifest,
 * archive, sha256, size, problem }`: `changed` says whether this is a version
 * the record does not hold yet.
 */
export function planItem(item, entry, publisher) {
  const files = new Map(item.files.map((file) => [file.path, file.bytes]));
  const make = (version) => {
    const manifest = makeManifest(item, version, publisher);
    const archive = itemArchive(manifest, files);
    return { version, manifest, archive, sha256: sha256(archive), size: archive.length };
  };
  const last = entry?.versions.at(-1);
  let made = make(last?.version ?? FIRST_VERSION);
  const changed = last === undefined || made.sha256 !== last.sha256 || entry.removed !== undefined;
  if (last !== undefined && made.sha256 !== last.sha256) made = make(nextVersion(last.version));
  const problem = made.size > DATA_ITEM_FILE_MAX_BYTES ? `its file is ${made.size} bytes; a home installs an item's file of at most ${DATA_ITEM_FILE_MAX_BYTES}` : null;
  return { ...made, changed, problem };
}
