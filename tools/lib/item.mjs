// An item's folder, items/<publisher>.<name>/, read and checked as a pull
// request's is. The folder holds the item's own files, so that whoever reads
// a submission sees the exact bytes that are published:
//
//   <name>.device.yaml   a device description; an item of descriptions holds
//                        one or several, at most 32
//   <name>.json          a recipe; an item of a recipe holds this one file
//   <name>.card.html     a card; an item of a card holds this one file, and
//                        the item's id ends in the id the card gives itself
//   <name>.page.json     a page of the home screen; an item of a page holds
//                        this one file, and the item's id ends in the id the
//                        page gives itself
//   item.json            what the files do not say themselves, all of it
//                        optional: { "name", "summary", "homesm",
//                        "languages", "replaces", "tested_with" }
//
// and nothing else: no folder, no link, no manifest and no checksum. The
// build writes the manifest, with each file's SHA-256, and numbers the
// versions (lib/manifest.mjs, lib/record.mjs).
//
// What a contributor must write is the one file. The item's name is the
// description's `title` (or its maker and model), or the recipe's, the
// card's or the page's `name`, and its summary the recipe's `description` or
// the card's or the page's `summary`, unless item.json gives another.
//
// A home shows more of an item than its name: a description's maker and
// model stand in "Add a device", its title and its settings' titles in the
// form that adds a device, a recipe's name among the recipes, a card's among
// the cards, a page's among the pages. So a community item's maker, model,
// title, its recipe's name and description, and its card's or its page's name
// and summary, are held to the same words as its name (lib/names.mjs), a
// setting's title and description to a length and to plain letters, and the
// other names in a card or a page to plain letters.
//
// A description whose id is one that HomeSM builds in would replace the
// built-in description in a home, for every device added with it: only the
// project's own items carry such an id.
//
// Everything here reads the folder as data: nothing of it is run.

import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { basename, join, resolve } from 'node:path';
import { itemPathProblem } from './archive.mjs';
import { cardDoes, cardManifest, cardProblems, cardTextProblems, readCard } from './card.mjs';
import { descriptionProblems, recipeProblems } from './content.mjs';
import { descriptionReach, recipeDoes } from './guard.mjs';
import { within } from './codes.mjs';
import { parseJson } from './json.mjs';
import { communityTextProblems, lookalikeProblem, reservedWord } from './names.mjs';
import { pageDoes, pageProblems, pageTextProblems } from './page.mjs';
import {
  CARD_SUFFIX,
  DESCRIPTION_MAX_BYTES,
  DESCRIPTION_SUFFIX,
  FILE_VALUES_MOST,
  HOMESM_RANGE,
  ITEM_FILE,
  ITEM_FILE_MAX_BYTES_META,
  ITEM_FILES_MOST,
  NAME_CHARACTERS_MOST,
  OFFICIAL_PREFIX,
  PAGE_SUFFIX,
  RECIPE_SUFFIX,
  SETTING_DESCRIPTION_CHARACTERS_MOST,
  SETTING_TITLE_CHARACTERS_MOST,
  SUMMARY_CHARACTERS_MOST,
  TESTED_WITH_CHARACTERS_MOST,
  TESTED_WITH_MOST,
} from './policy.mjs';
import { ITEM } from './repo.mjs';
import { readWritten, refusalText } from './written.mjs';

const MAX_NODES = FILE_VALUES_MOST;
const RANGE = /^(>=|>|<|<=|=)?\d+\.\d+\.\d+( (>=|>|<|<=)\d+\.\d+\.\d+)?$/;
const LANGUAGE = /^[a-z]{2}(-[A-Z]{2})?$/;
const META_KEYS = ['name', 'summary', 'homesm', 'languages', 'replaces', 'tested_with'];

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const tooLarge = (doc) => {
  let count = 0;
  const stack = [doc];
  while (stack.length) {
    const node = stack.pop();
    if (++count > MAX_NODES) return true;
    if (node && typeof node === 'object') for (const v of Object.values(node)) stack.push(v);
  }
  return false;
};

/** Whether an item's id is one of the project's own. */
export const isOfficial = (id) => id.split('.')[0] === OFFICIAL_PREFIX;

/**
 * Reads the item in `folder` and checks it. `contracts` are HomeSM's pinned
 * contracts (lib/contracts.mjs).
 *
 * Returns `{ id, official, kind, files, meta, descriptions, recipes, cards,
 * reach, problems }`: `files` are the item's own files as `{ path, bytes, sha256 }`,
 * by name; `meta` what the manifest is made from (`name`, `summary`,
 * `homesm`, `languages`, `replaces`, `testedWith`); `descriptions` the ids of
 * the device descriptions, `recipes` the id of the recipe and `cards` that
 * of the card; `card` what the manifest says of a card; `fixed` each
 * host an Official item's description writes out, as `{ path, address }`,
 * which the summary prints under the item's heading; `reach` the
 * lines of the summary that say what the item is, reaches or does, made from
 * its content. `kind` is null when the folder is no item.
 */
export function readItem(folder, { contracts }) {
  const id = basename(resolve(folder));
  const problems = [];
  const problem = (msg) => problems.push(msg);
  const result = { id, official: isOfficial(id), kind: null, files: [], meta: { homesm: HOMESM_RANGE }, descriptions: [], recipes: [], cards: [], reach: [], fixed: [], problems };

  if (!ITEM.test(id)) problem(`[folder_name] the folder's name is the item's id, <publisher>.<name>: the publisher's part is lower-case letters, digits and hyphens (a GitHub login in lower case), the name's part lower-case letters, digits and underscores beginning with a letter`);
  if (!existsSync(folder) || !lstatSync(folder).isDirectory()) {
    problem('[not_a_folder] is not a folder');
    return result;
  }
  const names = readdirSync(folder).sort();
  const data = [];
  let metaBytes = null;
  for (const name of names) {
    const stat = lstatSync(join(folder, name));
    if (!stat.isFile()) {
      problem(`[not_a_file] ${name}: an item's folder holds plain files only: no folder and no link`);
      continue;
    }
    if (name === ITEM_FILE) {
      if (stat.size > ITEM_FILE_MAX_BYTES_META) problem(`[item_json] ${name}: is ${stat.size} bytes; at most ${ITEM_FILE_MAX_BYTES_META}`);
      else metaBytes = readFileSync(join(folder, name));
      continue;
    }
    if (name === 'manifest.json' || name === 'source.json') {
      problem(`[manifest_in_folder] ${name}: the build writes the manifest and its checksums; an item's folder holds the item's own files only`);
      continue;
    }
    const wrong = itemPathProblem(name);
    if (wrong) {
      problem(`[file_name] the file name ${JSON.stringify(name)} ${wrong}`);
      continue;
    }
    if (![DESCRIPTION_SUFFIX, RECIPE_SUFFIX, CARD_SUFFIX, PAGE_SUFFIX].some((suffix) => name.endsWith(suffix))) {
      problem(`[not_an_item_file] ${name}: an item's folder holds device descriptions (${DESCRIPTION_SUFFIX}), or one recipe (${RECIPE_SUFFIX}), or one card (${CARD_SUFFIX}), or one page (${PAGE_SUFFIX}), and ${ITEM_FILE}; nothing else`);
      continue;
    }
    if (stat.size > DESCRIPTION_MAX_BYTES) {
      problem(`[too_large] ${name}: is ${stat.size} bytes; a file of an item is at most ${DESCRIPTION_MAX_BYTES}`);
      continue;
    }
    const bytes = readFileSync(join(folder, name));
    if (bytes.length === 0) {
      problem(`[empty] ${name}: is empty`);
      continue;
    }
    data.push({ path: name, bytes, sha256: sha256(bytes) });
  }

  // Its kind, from its files.
  const descriptions = data.filter((f) => f.path.endsWith(DESCRIPTION_SUFFIX));
  const pages = data.filter((f) => f.path.endsWith(PAGE_SUFFIX));
  const recipes = data.filter((f) => f.path.endsWith(RECIPE_SUFFIX) && !pages.includes(f));
  const cards = data.filter((f) => f.path.endsWith(CARD_SUFFIX));
  if ([descriptions, recipes, cards, pages].filter((files) => files.length).length > 1) problem(`[item_kind] holds ${data.map((f) => f.path).join(', ')}: an item is either device descriptions or one recipe or one card or one page`);
  else if (descriptions.length > ITEM_FILES_MOST) problem(`[item_kind] holds ${descriptions.length} device descriptions; an item holds at most ${ITEM_FILES_MOST}`);
  else if (descriptions.length) result.kind = 'device_descriptions';
  else if (recipes.length === 1) result.kind = 'recipe';
  else if (recipes.length > 1) problem(`[item_kind] holds ${recipes.length} recipes; a recipe item is one file`);
  else if (cards.length === 1) result.kind = 'card';
  else if (cards.length > 1) problem(`[item_kind] holds ${cards.length} cards; a card item is one file`);
  else if (pages.length === 1) result.kind = 'page';
  else if (pages.length > 1) problem(`[item_kind] holds ${pages.length} pages; a page's item is one file`);
  else if (!problems.length) problem(`[item_kind] holds no device description (${DESCRIPTION_SUFFIX}), no recipe (${RECIPE_SUFFIX}), no card (${CARD_SUFFIX}) and no page (${PAGE_SUFFIX})`);
  if (!result.kind) return result;
  result.files = data;

  // Its files, each read as what the item's kind says it is.
  const docs = [];
  const seen = new Set();
  for (const file of data) {
    let doc;
    try {
      if (['recipe', 'page'].includes(result.kind)) doc = parseJson(file.bytes);
      else if (result.kind === 'card') doc = readCard(new TextDecoder('utf-8', { fatal: true }).decode(file.bytes));
      else {
        // How each value is written, before the reader's own rules (lib/written.mjs).
        const read = readWritten(new TextDecoder('utf-8', { fatal: true }).decode(file.bytes), contracts.textPlaces);
        if (read.refused.length) {
          for (const r of read.refused) problem(`[schema] ${file.path}: ${refusalText(r)}`);
          continue;
        }
        if (read.error !== null) throw new Error(read.error);
        ({ doc } = read);
      }
    } catch (e) {
      problem(`[schema] ${file.path}: cannot be read: ${String(e.message).split('\n')[0]}`);
      continue;
    }
    if (tooLarge(doc)) {
      problem(`[schema] ${file.path}: holds more than ${MAX_NODES} values`);
      continue;
    }
    const shape = result.kind === 'recipe' ? contracts.recipe(doc) : result.kind === 'card' ? cardProblems(doc, contracts) : result.kind === 'page' ? pageProblems(doc, contracts) : contracts.description(doc);
    for (const p of shape) problem(`[schema] ${file.path}: ${p}`);
    if (shape.length) continue;
    docs.push({ path: file.path, doc });
    if (result.kind === 'recipe') {
      for (const p of recipeProblems(doc, contracts)) problem(within(file.path, p));
      result.recipes.push(doc.id);
      result.reach.push({ path: file.path, title: `the recipe ${doc.id}`, lines: recipeDoes(doc, contracts.kinds) });
      // The home lists a recipe under its own name and description.
      if (!result.official) {
        for (const field of ['name', 'description']) {
          if (typeof doc[field] === 'string') for (const p of communityTextProblems(`the recipe's ${field}`, doc[field])) problem(within(file.path, p));
        }
      }
      continue;
    }
    if (result.kind === 'card') {
      // A home installs a card only under the id it gives itself.
      if (id.split('.')[1] !== doc.id) problem(`[folder_name] ${file.path}: the card's id is ${doc.id}, so its item's is <publisher>.${doc.id}`);
      result.cards.push(doc.id);
      result.card = cardManifest(doc, file.path);
      result.reach.push({ path: file.path, title: `the card ${doc.id}`, lines: cardDoes(doc) });
      if (!result.official) for (const p of cardTextProblems(doc)) problem(within(file.path, p));
      continue;
    }
    if (result.kind === 'page') {
      // A home installs a page only under the id it gives itself.
      if (id.split('.')[1] !== doc.id) problem(`[folder_name] ${file.path}: the page's id is ${doc.id}, so its item's is <publisher>.${doc.id}`);
      result.reach.push({ path: file.path, title: `the page ${doc.id}`, lines: pageDoes(doc) });
      if (!result.official) for (const p of pageTextProblems(doc)) problem(within(file.path, p));
      continue;
    }
    for (const p of descriptionProblems(doc, contracts)) problem(within(file.path, p));
    if (!['http', 'mqtt', 'modbus'].includes(doc.protocol)) problem(`[protocol_not_open] ${file.path}: a ${doc.protocol} description is read by that protocol's own module, which takes none from the marketplace; open here: http, mqtt, modbus`);
    if (seen.has(doc.id)) problem(`[duplicate_description] ${file.path}: the description ${doc.id} is in this item twice`);
    seen.add(doc.id);
    const reach = descriptionReach(doc, { official: result.official, contracts });
    for (const p of reach.problems) problem(within(file.path, p));
    result.reach.push({ path: file.path, title: `the description ${doc.id} (${doc.protocol})`, lines: reach.lines });
    if (reach.fixed) result.fixed.push({ path: file.path, address: reach.fixed });
    if (!result.official) {
      if (contracts.builtIn.has(doc.id)) {
        problem(`[built_in_id] ${file.path}: the id ${doc.id} is that of a description built into HomeSM, which this one would replace in a home for every device added with it; only the project's own items carry such an id. Give the description an id of its own`);
      }
      // What a home shows of a description with no label beside it.
      for (const field of ['maker', 'model', 'title']) {
        if (typeof doc[field] === 'string') for (const p of communityTextProblems(`the description's ${field}`, doc[field])) problem(within(file.path, p));
      }
      if (typeof doc.notes === 'string' && lookalikeProblem(doc.notes)) problem(`[lookalike] ${file.path}: notes ${lookalikeProblem(doc.notes)}`);
    }
    for (const [name, setting] of Object.entries(doc.settings ?? {})) {
      for (const [field, most] of [['title', SETTING_TITLE_CHARACTERS_MOST], ['description', SETTING_DESCRIPTION_CHARACTERS_MOST]]) {
        const text = setting?.[field];
        if (typeof text !== 'string') continue;
        if ([...text].length > most) problem(`[${field === 'title' ? 'setting_title_too_long' : 'setting_explanation_too_long'}] ${file.path}: /settings/${name}/${field} is ${[...text].length} characters; at most ${most}`);
        const hidden = result.official ? null : lookalikeProblem(text);
        if (hidden) problem(`[lookalike] ${file.path}: /settings/${name}/${field} ${hidden}`);
      }
    }
  }
  result.descriptions = [...seen].sort();

  // item.json, and what the manifest is made from.
  let meta = {};
  if (metaBytes) {
    try {
      meta = parseJson(metaBytes);
    } catch (e) {
      problem(`[item_json] ${ITEM_FILE}: cannot be read: ${e.message}`);
    }
    if (!isObject(meta)) {
      problem(`[item_json] ${ITEM_FILE}: must be an object`);
      meta = {};
    }
    for (const key of Object.keys(meta)) if (!META_KEYS.includes(key)) problem(`[item_json] ${ITEM_FILE}: ${key} is not one of ${META_KEYS.join(', ')}`);
  }
  const text = (key, most) => {
    const value = meta[key];
    if (value === undefined) return undefined;
    if (typeof value !== 'string' || value.trim() === '' || value !== value.trim() || [...value].length > most) {
      problem(`[item_json] ${ITEM_FILE}: ${key} is text of 1 to ${most} characters, with no space at its ends`);
      return undefined;
    }
    return value;
  };
  const first = docs[0]?.doc;
  const own = ['recipe', 'card', 'page'].includes(result.kind) ? first?.name : docs.length === 1 ? (first?.title ?? `${first?.maker} ${first?.model}`) : undefined;
  const name = text('name', NAME_CHARACTERS_MOST) ?? (meta.name === undefined ? own : undefined);
  if (meta.name === undefined) {
    if (docs.length > 1) problem(`[item_json] ${ITEM_FILE}: an item of several descriptions needs a name: { "name": "..." }`);
    else if (typeof name === 'string' && [...name].length > NAME_CHARACTERS_MOST) {
      problem(`[name_too_long] the item's name is taken from its file (${JSON.stringify(name)}), which is longer than ${NAME_CHARACTERS_MOST} characters: give a shorter one in ${ITEM_FILE}, { "name": "..." }`);
    }
  }
  const said = result.kind === 'recipe' ? first?.description : ['card', 'page'].includes(result.kind) ? first?.summary : undefined;
  const ownSummary = typeof said === 'string' && [...said].length <= SUMMARY_CHARACTERS_MOST ? said : undefined;
  const summary = text('summary', SUMMARY_CHARACTERS_MOST) ?? (meta.summary === undefined ? ownSummary : undefined);
  if (meta.homesm !== undefined && (typeof meta.homesm !== 'string' || !RANGE.test(meta.homesm))) problem(`[item_json] ${ITEM_FILE}: homesm is a range of HomeSM's versions, such as ">=0.4.0" or ">=0.4.0 <2.0.0"`);
  if (meta.languages !== undefined && (!Array.isArray(meta.languages) || meta.languages.length === 0 || new Set(meta.languages).size !== meta.languages.length || !meta.languages.every((l) => typeof l === 'string' && LANGUAGE.test(l)))) {
    problem(`[item_json] ${ITEM_FILE}: languages is a list of language codes, each once: ["en", "de"]`);
  }
  if (meta.replaces !== undefined && (typeof meta.replaces !== 'string' || !ITEM.test(meta.replaces) || meta.replaces === id)) problem(`[item_json] ${ITEM_FILE}: replaces is the id of another item, the abandoned one this item takes over from`);
  if (meta.tested_with !== undefined) {
    const shaped = Array.isArray(meta.tested_with) && meta.tested_with.length >= 1 && meta.tested_with.length <= TESTED_WITH_MOST && meta.tested_with.every((t) => typeof t === 'string' && t.trim() !== '' && [...t].length <= TESTED_WITH_CHARACTERS_MOST && !lookalikeProblem(t));
    if (!result.official) problem(`[tested_with] ${ITEM_FILE}: tested_with is for the project's own items: the app shows it under the label Official, as HomeSM's word`);
    else if (!shaped) problem(`[tested_with] ${ITEM_FILE}: tested_with is a list of 1 to ${TESTED_WITH_MOST} texts of at most ${TESTED_WITH_CHARACTERS_MOST} characters, each a device and its firmware`);
  }
  result.meta = {
    name: typeof name === 'string' ? name : undefined,
    summary,
    homesm: typeof meta.homesm === 'string' && RANGE.test(meta.homesm) ? meta.homesm : HOMESM_RANGE,
    languages: Array.isArray(meta.languages) ? meta.languages : undefined,
    replaces: typeof meta.replaces === 'string' ? meta.replaces : undefined,
    testedWith: result.official && Array.isArray(meta.tested_with) ? meta.tested_with : undefined,
    /** Whether the name and the summary are the author's own words in item.json, or taken from the item's file. */
    nameFrom: meta.name !== undefined ? ITEM_FILE : data[0]?.path,
    summaryFrom: meta.summary !== undefined ? ITEM_FILE : summary !== undefined ? data[0]?.path : undefined,
  };
  if (result.meta.name === undefined && !problems.length) problem(`[item_json] the item has no name: give one in ${ITEM_FILE}, { "name": "..." }`);

  // What a community item's texts may not be (lib/names.mjs).
  if (!result.official) {
    const word = reservedWord(id.split('.')[0]);
    if (word) problem(`[login_reserved] the id's first part holds "${word}", which no community item's id does`);
    if (result.meta.name !== undefined) problems.push(...communityTextProblems('the name', result.meta.name));
    if (result.meta.summary !== undefined) problems.push(...communityTextProblems('the summary', result.meta.summary));
  }
  return result;
}
