// The check of a published folder (lib/site.mjs), as a home would take it:
// the catalogue, every data item's file, every app's address in its author's
// own releases, the record, and nothing else.

import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { openItemArchive, sha256 } from './archive.mjs';
import { parseJson } from './json.mjs';
import { baseProblem, fileAddress, releaseAddress, sitePlace } from './layout.mjs';
import { isLabelName } from './names.mjs';
import { APP_FILE_MAX_BYTES, CATALOGUE_BASE, CATALOGUE_FILE, CATALOGUE_MAX_BYTES, ISSUED_AHEAD_MOST_SECONDS, ITEM_FILE_MAX_BYTES, OFFICIAL_PREFIX, RECORD_FILE } from './policy.mjs';
import { readRecord } from './record.mjs';

/** Every entry under `dir`, as places with "/" between their parts: `files`, and `others` for what is neither a file nor a folder. */
export function walk(dir) {
  const files = [];
  const others = [];
  const visit = (folder, prefix) => {
    for (const name of readdirSync(folder).sort()) {
      const path = join(folder, name);
      const place = prefix ? `${prefix}/${name}` : name;
      const stat = lstatSync(path);
      if (stat.isDirectory()) visit(path, place);
      else if (stat.isFile()) files.push(place);
      else others.push(place);
    }
  };
  visit(dir, '');
  return { files, others };
}

/**
 * Checks the published folder `site`:
 *
 * - catalogue.json is JSON as it is, no larger than a home reads, that fits
 *   HomeSM's catalogue schema, each manifest its manifest schema, and each
 *   item's first version its manifest's; it was made at most a day after
 *   `now`, in seconds since 1970, since a home refuses a later one;
 * - each version of an app is a release of the repository the catalogue names
 *   for it, whose owner is the item's author (for an official one the
 *   organisation homesm), no larger than a home takes, and the record holds
 *   its checksum and its length;
 * - a label could be drawn for every item: an official item is one of the
 *   project's own ids, a community item names an author by login and number,
 *   whose shown name is one a label may show, and its id begins with a login;
 * - every version of a data item has the address
 *   <base>/items/<id>/<version>/<id>-<version>.tar, and that file is in the
 *   folder with the SHA-256 and the length the catalogue gives;
 * - every such file is an item's file (lib/archive.mjs): an archive of its
 *   manifest and of the files that manifest lists, each with the manifest's
 *   SHA-256, and nothing else; the manifest inside is the one the catalogue
 *   carries;
 * - a withdrawn version is not on offer, and nothing blocked is;
 * - record.json holds every version on offer with the same SHA-256 and
 *   length, as its item's last version, and no item that is on offer is
 *   marked as removed;
 * - the file of a data item's version before may be there too, with the
 *   SHA-256 and the length the record gives, unless that version is withdrawn;
 * - the folder holds nothing else.
 *
 * Returns `{ problems, items, apps, withdrawn, blocked, files }`: `items`
 * and `apps` count the data items and the apps, `files` the data items'
 * files.
 */
export function checkSite({ contracts, site, base = CATALOGUE_BASE, now = Date.now() / 1000 } = {}) {
  const problems = [];
  const result = { problems, items: 0, apps: 0, withdrawn: 0, blocked: 0, files: 0 };
  const wrongBase = baseProblem(base);
  if (wrongBase) {
    problems.push(`the base address ${JSON.stringify(base)} ${wrongBase}`);
    return result;
  }
  if (!existsSync(site) || !lstatSync(site).isDirectory()) {
    problems.push('is not a folder');
    return result;
  }

  const expected = new Set([CATALOGUE_FILE, RECORD_FILE]);
  const document = readCatalogue({ contracts, site, problems });
  const { record, problems: recordProblems } = readRecord(site);
  problems.push(...recordProblems);
  if (!existsSync(join(site, RECORD_FILE))) problems.push(`${RECORD_FILE}: is missing`);
  if (document) {
    if (document.issued > now + ISSUED_AHEAD_MOST_SECONDS) problems.push(`${CATALOGUE_FILE}: says it was made more than a day from now; a home refuses it`);
    result.withdrawn = document.withdrawn.length;
    result.blocked = document.blocked?.length ?? 0;
    const withdrawn = new Set(document.withdrawn.map((w) => `${w.id} ${w.version}`));
    const ids = new Set();
    for (const [i, item] of document.items.entries()) {
      const shape = contracts.manifest(item.manifest);
      if (shape.length) {
        for (const p of shape) problems.push(`${CATALOGUE_FILE}: items/${i}/manifest: ${p}`);
        continue;
      }
      const { manifest } = item;
      const what = `${CATALOGUE_FILE}: item ${manifest.id}`;
      if (ids.has(manifest.id)) problems.push(`${what}: is listed twice`);
      ids.add(manifest.id);
      const isApp = manifest.item === 'module';
      result[isApp ? 'apps' : 'items'] += 1;
      if (document.blocked?.some((b) => b.id === manifest.id || (isApp && b.repository === item.repository.name))) problems.push(`${what}: is blocked and still on offer`);
      const [first] = item.versions;
      if (first.version !== manifest.version || first.homesm !== manifest.homesm) problems.push(`${what}: the first version is not the manifest's`);

      // Its label.
      const own = manifest.id.split('.')[0] === OFFICIAL_PREFIX;
      if ((item.level === 'official') !== own) problems.push(`${what}: is ${item.level}; an item is official exactly when its id begins with ${OFFICIAL_PREFIX}.`);
      if (item.level === 'community') {
        if (!isLabelName(item.author.name)) problems.push(`${what}: its author's name ${JSON.stringify(item.author.name)} is not one a label may show`);
        const entry = record.items[manifest.id];
        if (entry && entry.author?.id !== item.author.id) problems.push(`${what}: its author is the account ${item.author.id}; the record says ${entry.author?.id}`);
      }

      const versions = new Set();
      for (const version of item.versions) {
        if (versions.has(version.version)) problems.push(`${what}: version ${version.version} is listed twice`);
        versions.add(version.version);
        if (withdrawn.has(`${manifest.id} ${version.version}`)) problems.push(`${what}: version ${version.version} is withdrawn and still on offer`);
        if (isApp) continue;
        const address = fileAddress(base, manifest.id, version.version);
        if (version.url !== address) problems.push(`${what}: the address of version ${version.version} is ${version.url}, not ${address}`);
        const place = sitePlace(manifest.id, version.version);
        expected.add(place);
        const path = join(site, ...place.split('/'));
        if (!existsSync(path) || !lstatSync(path).isFile()) {
          problems.push(`${place}: is missing; the catalogue names it`);
          continue;
        }
        result.files += 1;
        const size = lstatSync(path).size;
        if (size > ITEM_FILE_MAX_BYTES) {
          problems.push(`${place}: is ${size} bytes; the catalogue says ${version.size}`);
          continue;
        }
        const bytes = readFileSync(path);
        const digest = sha256(bytes);
        if (digest !== version.sha256) {
          problems.push(`${place}: its SHA-256 is ${digest}; the catalogue says ${version.sha256}`);
          continue;
        }
        if (bytes.length !== version.size) {
          problems.push(`${place}: is ${bytes.length} bytes; the catalogue says ${version.size}`);
          continue;
        }
        // The file as a home opens it, once it is the one the catalogue names.
        const opened = openItemArchive(bytes);
        if (opened.problem) {
          problems.push(`${place}: ${opened.problem}`);
          continue;
        }
        const inside = opened.manifest;
        if (inside.id !== manifest.id || inside.version !== version.version || inside.item !== manifest.item) {
          problems.push(`${place}: the manifest inside is of ${inside.id} ${inside.version} (${inside.item}), not of ${manifest.id} ${version.version} (${manifest.item})`);
        } else if (version === first && JSON.stringify(inside) !== JSON.stringify(manifest)) {
          problems.push(`${place}: the manifest inside is not the one the catalogue carries for this version`);
        }
        const last = record.items[manifest.id]?.versions.at(-1);
        if (version === first && (!last || last.version !== version.version || last.sha256 !== version.sha256 || last.size !== version.size)) {
          problems.push(`${RECORD_FILE}: the last version it holds of ${manifest.id} is not the one on offer, ${version.version}`);
        }
      }
      const before = record.items[manifest.id]?.versions.at(-2);
      if (!isApp && before && !withdrawn.has(`${manifest.id} ${before.version}`)) {
        const place = sitePlace(manifest.id, before.version);
        const path = join(site, ...place.split('/'));
        if (existsSync(path) && lstatSync(path).isFile()) {
          expected.add(place);
          const bytes = readFileSync(path);
          if (sha256(bytes) !== before.sha256 || bytes.length !== before.size) problems.push(`${place}: is not the file the record holds for this version`);
        }
      }
      if (isApp) appProblems(item, record.items[manifest.id]).forEach((why) => problems.push(`${what}: ${why}`));
      if (record.items[manifest.id]?.removed !== undefined) problems.push(`${RECORD_FILE}: ${manifest.id} is on offer and marked as removed`);
    }
    for (const [id, entry] of Object.entries(record.items)) {
      if (!ids.has(id) && entry.removed === undefined) problems.push(`${RECORD_FILE}: ${id} is not on offer and not marked as removed`);
    }
  }

  // Exactly these files. Without a catalogue that reads, the items' files
  // cannot be told from others, and the catalogue's own problem is enough.
  const found = walk(site);
  for (const place of found.others) problems.push(`${place}: is neither a file nor a folder`);
  if (document) for (const place of found.files) if (!expected.has(place)) problems.push(`${place}: is not a file the catalogue names; the published folder holds nothing else`);
  return result;
}

/** The catalogue document of the folder, or null with the problems reported. */
function readCatalogue({ contracts, site, problems }) {
  const file = join(site, CATALOGUE_FILE);
  if (!existsSync(file) || !lstatSync(file).isFile()) {
    problems.push(`${CATALOGUE_FILE}: is missing`);
    return null;
  }
  if (lstatSync(file).size > CATALOGUE_MAX_BYTES) {
    problems.push(`${CATALOGUE_FILE}: is larger than ${CATALOGUE_MAX_BYTES} bytes; a home reads no more`);
    return null;
  }
  let document;
  try {
    document = parseJson(readFileSync(file));
  } catch (e) {
    problems.push(`${CATALOGUE_FILE}: cannot be read: ${e.message}`);
    return null;
  }
  const wrong = contracts.catalogue(document);
  if (wrong.length) {
    for (const p of wrong) problems.push(`${CATALOGUE_FILE}: does not fit HomeSM's schema: ${p}`);
    return null;
  }
  return document;
}

/** What is wrong with an app of the catalogue, whose files are not here: `entry` is the record's of it. */
function appProblems({ level, author, repository, versions }, entry) {
  const problems = [];
  if (level === 'official' ? !repository.name.startsWith(`${OFFICIAL_PREFIX}/`) : repository.owner !== author.id) problems.push("its author is not its repository's owner");
  if (entry?.app !== true) problems.push('the record does not hold it as an app');
  for (const v of versions) {
    if (v.url !== releaseAddress(repository.name, v.version)) problems.push(`the address of version ${v.version} is not a release of ${repository.name}`);
    if (v.size > APP_FILE_MAX_BYTES) problems.push(`version ${v.version} is larger than a home takes`);
    if (!entry?.versions.some((k) => k.version === v.version && k.sha256 === v.sha256 && k.size === v.size)) problems.push(`the record does not hold version ${v.version} with this checksum and length`);
  }
  return problems;
}
