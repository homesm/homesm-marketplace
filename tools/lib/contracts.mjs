// HomeSM's contracts, as the checks read them: the schemas for a manifest, a
// device description, a rule document, a card, a shared page, the catalogue and an app's
// release, the capability catalogue with its kinds and units, and the ids of the
// descriptions built into HomeSM. They are read from the pinned copy in
// this repository's contracts/ folder (lib/pinned.mjs), never from another
// repository.
//
// This file loads the two packages of the lock file (ajv, js-yaml).

import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import Ajv2020 from 'ajv/dist/2020.js';
import yaml from 'js-yaml';
import { SCHEMAS, readBuiltIn, readMdnsServices } from './pinned.mjs';
import { textPlaces } from './written.mjs';
import { contractsDir } from './tree.mjs';

export { contractsDir, repoRoot, treeDir } from './tree.mjs';

const isUri = (text) => {
  if (/\s/.test(text)) return false;
  try {
    new URL(text);
    return true;
  } catch {
    return false;
  }
};

/**
 * The place in `doc` of the first text or member's name that holds half of a
 * character, the outermost before what lies deeper, or null. The numbers
 * U+D800 to U+DFFF stand for halves: two of them, written one after the
 * other, are one character, and one alone is no text. JSON and YAML can write
 * one alone ("\ud800"), and the readers here take it; a home's reader refuses
 * the whole file, and with it a whole catalogue for one name in it.
 */
function halfCharacterAt(doc) {
  // The list grows while it is gone through: no file is nested too deep for it.
  const places = [['', doc]];
  for (const [at, value] of places) {
    if (typeof value === 'string' && !value.isWellFormed()) return at || '/';
    if (value === null || typeof value !== 'object') continue;
    for (const [key, inner] of Object.entries(value)) {
      if (!key.isWellFormed()) return at || '/';
      places.push([`${at}/${key}`, inner]);
    }
  }
  return null;
}

const cache = new Map();

/**
 * Loads the contracts once per folder. Throws with a plain message when the
 * folder is not a copy of HomeSM's `contracts`.
 */
export function loadContracts(dir = contractsDir()) {
  if (cache.has(dir)) return cache.get(dir);
  const schemaDir = join(dir, 'schemas');
  // The options of the main project's own contract check
  // (tools/contracts/validate.mjs), so both read a schema the same way.
  const ajv = new Ajv2020({ allErrors: true, strict: true, strictTypes: false, strictTuples: false, strictRequired: false });
  ajv.addFormat('uri', { type: 'string', validate: isUri });
  const ids = {};
  for (const name of SCHEMAS) {
    const file = join(schemaDir, `${name}.schema.json`);
    if (!existsSync(file)) throw new Error(`HomeSM's contracts at ${dir} have no schemas/${name}.schema.json: the pinned copy is not whole (tools/pin-contracts.mjs makes it)`);
    const schema = JSON.parse(readFileSync(file, 'utf8'));
    ajv.addSchema(schema);
    ids[name] = schema.$id;
  }
  const validator = (ref) => {
    const validate = ajv.getSchema(ref);
    if (!validate) throw new Error(`HomeSM's contracts at ${dir} have no schema ${ref}`);
    return (doc) => {
      const problems = validate(doc) ? [] : validate.errors.slice(0, 10).map(errorText);
      // What no schema says, and every document a home reads is held to.
      const half = halfCharacterAt(doc);
      return half === null ? problems : [`${half} holds half of a character (one of U+D800 to U+DFFF alone, such as \\ud800), which no home can read`, ...problems];
    };
  };

  const readYaml = (file) => yaml.load(readFileSync(file, 'utf8'));
  const byId = (list) => new Map((list ?? []).map((x) => [x.id, x]));

  const capabilities = new Map();
  const capDir = join(dir, 'capabilities');
  for (const file of readdirSync(capDir).filter((f) => /\.ya?ml$/.test(f)).sort()) {
    const doc = readYaml(join(capDir, file));
    capabilities.set(doc.id, {
      values: byId(doc.values),
      commands: byId(doc.commands),
      events: byId(doc.events),
      features: byId(doc.features),
    });
  }
  const kinds = byId(readYaml(join(dir, 'kinds.yaml')).kinds);
  const units = byId(readYaml(join(dir, 'units.yaml')).units);

  const contracts = {
    dir,
    manifest: validator(ids.manifest),
    description: validator(ids['device-description']),
    /** Where a description's schema takes only a text (lib/written.mjs). */
    textPlaces: textPlaces((name) => JSON.parse(readFileSync(join(schemaDir, name), 'utf8'))),
    recipe: validator(`${ids.rule}#/$defs/recipe`),
    card: validator(ids.card),
    page: validator(ids.page),
    catalogue: validator(ids.catalogue),
    appRelease: validator(ids['app-release']),
    capabilities,
    kinds,
    units,
    /** The ids of the descriptions built into HomeSM. */
    builtIn: readBuiltIn(dir),
    /** The service types of mDNS: generic ones and HomeSM's modules' (lib/pinned.mjs). */
    mdns: readMdnsServices(dir),
  };
  cache.set(dir, contracts);
  return contracts;
}

function errorText(err) {
  const extra = err.params?.additionalProperty ? ` (${err.params.additionalProperty})` : '';
  return `${err.instancePath || '/'} ${err.message}${extra}`;
}
