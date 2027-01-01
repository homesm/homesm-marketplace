// The pinned copy of what the checks read from the main project: the
// schemas of a manifest, a device description, a rule document, a card, a
// shared page, the catalogue and an app's release, and the capability catalogue with its kinds
// and units. It lives in contracts/, so that a fork's check needs no other
// repository and no token. tools/pin-contracts.mjs makes it from the main
// project's tree; a test compares the two when that tree is beside this
// repository.
//
// The copy holds the shared cases of HomeSM's Share check too
// (share-cases/): files with the verdict each must get, which HomeSM's tests
// and this repository's tests both run, so that the two checks, two
// programs, refuse the same files with the same codes.
//
// Beside the copy stands a list made from the main project's code: the ids of
// the descriptions built into HomeSM (built-in-descriptions.json). A
// description with one of those ids replaces the built-in one in a home, for
// every device that was added with it, so only the project's own items carry
// one (lib/item.mjs); a home refuses any other (HomeSM's
// docs/contracts/marketplace.md, "A description from the marketplace").
//
// Node's built-ins only.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

/** The schemas the checks read, by their names without `.schema.json`. */
export const SCHEMAS = ['common', 'manifest', 'device-description', 'rule', 'card', 'page', 'catalogue', 'app-release'];

/**
 * The service types of mDNS for descriptions: the generic ones, which an
 * entry of `match` must narrow, and those of HomeSM's own modules, which a
 * description from the marketplace names none of.
 */
export const MDNS_SERVICES = 'mdns-services.json';

/** The pinned list of service types: `generic` a Set, `modules` a Map of a type to its module. Throws when it cannot be read. */
export function readMdnsServices(dir) {
  const doc = JSON.parse(readFileSync(join(dir, MDNS_SERVICES), 'utf8'));
  if (doc.format !== 1 || !Array.isArray(doc.generic) || typeof doc.modules !== 'object') throw new Error(`${MDNS_SERVICES} is not format 1`);
  const modules = new Map();
  for (const [module, types] of Object.entries(doc.modules)) for (const t of types) modules.set(t, module);
  // The devices a module finds by a generic type and the start of their name.
  const named = [];
  for (const [module, list] of Object.entries(doc.named ?? {})) for (const n of list) named.push({ module, service: n.service, prefix: n.prefix });
  return { generic: new Set(doc.generic), modules, named };
}

/** The folder of the shared cases: files and the verdict HomeSM's check and this one both give each (cases.json). */
export const SHARE_CASES = 'share-cases';

/** The file that says what the copy was made from. */
export const PINNED_FILE = 'PINNED.json';

/** Every file of a contracts folder that belongs to the copy, as places with "/" between their parts, in order. */
export function pinnedPlaces(dir) {
  const places = SCHEMAS.map((name) => `schemas/${name}.schema.json`);
  places.push('kinds.yaml', 'units.yaml', MDNS_SERVICES);
  const capabilities = join(dir, 'capabilities');
  if (existsSync(capabilities)) {
    for (const file of readdirSync(capabilities).filter((f) => /\.ya?ml$/.test(f)).sort()) places.push(`capabilities/${file}`);
  }
  // The shared cases of HomeSM's Share check, which this repository's check
  // runs too (tools/test/share-cases.test.mjs).
  const cases = join(dir, SHARE_CASES);
  if (existsSync(cases)) {
    for (const file of readdirSync(cases).filter((f) => !f.startsWith('.')).sort()) places.push(`${SHARE_CASES}/${file}`);
  }
  return places.sort();
}

/**
 * The ids of the descriptions built into HomeSM, in order, read from the main
 * project's tree: the files its module for described devices includes
 * (crates/homesm-described/src/desc.rs), each by the `id` it gives itself.
 */
export function builtInIds(tree) {
  const source = readFileSync(join(tree, 'crates', 'homesm-described', 'src', 'desc.rs'), 'utf8');
  const files = [...source.matchAll(/include_str!\(\s*"\.\.\/\.\.\/\.\.\/(contracts\/examples\/device-descriptions\/[^"]+)"/g)].map((m) => m[1]);
  if (files.length === 0) throw new Error(`no built-in description was found in ${tree}/crates/homesm-described/src/desc.rs`);
  return files
    .map((place) => {
      const id = /^id:\s*([a-z0-9_.]+)\s*$/m.exec(readFileSync(join(tree, ...place.split('/')), 'utf8'))?.[1];
      if (!id) throw new Error(`${place} of the main project names no id`);
      return id;
    })
    .sort();
}

/** The pinned list of those ids in a contracts folder: `{ "format": 1, "ids": [...] }`. Throws when it is missing or not that. */
export function readBuiltIn(dir) {
  const file = join(dir, 'built-in-descriptions.json');
  if (!existsSync(file)) throw new Error(`HomeSM's contracts at ${dir} have no built-in-descriptions.json: the pinned copy is not whole (tools/pin-contracts.mjs makes it)`);
  const doc = JSON.parse(readFileSync(file, 'utf8'));
  if (doc?.format !== 1 || !Array.isArray(doc.ids) || !doc.ids.every((id) => typeof id === 'string')) throw new Error(`${file} is not { "format": 1, "ids": [...] }`);
  return new Set(doc.ids);
}

/** The bytes of a text file with its line ends as git keeps them here: line feeds. */
export const normalized = (bytes) => Buffer.from(bytes.toString('utf8').replace(/\r\n/g, '\n'), 'utf8');

/** One checksum over the copy: of each place and its file's SHA-256. */
export function pinnedDigest(dir) {
  const hash = createHash('sha256');
  for (const place of pinnedPlaces(dir)) {
    const file = join(dir, ...place.split('/'));
    hash.update(`${place}\0${existsSync(file) ? createHash('sha256').update(normalized(readFileSync(file))).digest('hex') : 'missing'}\n`);
  }
  return hash.digest('hex');
}
