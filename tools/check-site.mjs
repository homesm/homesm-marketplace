#!/usr/bin/env node
// Checks a published folder, out/site or the folder given with --site, as a
// home would take it (lib/site-check.mjs):
//
//   node tools/check-site.mjs [--site <folder>] [--base <address>]
//
// - catalogue.json is a plain file that fits HomeSM's catalogue schema, and
//   each manifest in it the manifest's schema; it was not made more than a
//   day from now, which a home refuses;
// - a label could be drawn for every item;
// - every version of a data item has the address
//   <base>/items/<id>/<version>/<id>-<version>.tar
//   (the branch `published` on GitHub when --base is left out), and that file
//   is in the folder with the SHA-256 and the length the catalogue gives;
// - the file of the version before may be there too, with the SHA-256 and the
//   length the record gives;
// - every version of an app is a release of the repository the catalogue names
//   for it, with the SHA-256 and the length the record holds;
// - every such file is an item's file: a tar archive of its manifest and of
//   the files that manifest lists, each with the manifest's SHA-256, and
//   nothing else; the manifest inside is the one the catalogue carries;
// - a withdrawn version is not on offer, and nothing blocked is;
// - record.json agrees with the catalogue;
// - the folder holds nothing else.
//
// Exits 0 when nothing is wrong, 1 with every problem, 2 when it was called
// wrongly.

import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadContracts, repoRoot } from './lib/contracts.mjs';
import { CATALOGUE_BASE } from './lib/policy.mjs';
import { checkSite } from './lib/site-check.mjs';

const usage = 'usage: node tools/check-site.mjs [--site <folder>] [--base <address>]';
let values;
try {
  ({ values } = parseArgs({ options: { site: { type: 'string' }, base: { type: 'string' } }, strict: true }));
} catch (e) {
  console.error(`${e.message}\n${usage}`);
  process.exit(2);
}
const site = values.site === undefined ? join(repoRoot, 'out', 'site') : resolve(values.site);
const shown = (relative(process.cwd(), site) || site).replaceAll('\\', '/');

let contracts;
try {
  contracts = loadContracts();
} catch (e) {
  console.error(e.message);
  process.exit(2);
}

const { problems, items, apps, withdrawn, blocked, files } = checkSite({ contracts, site, base: values.base ?? CATALOGUE_BASE });
if (problems.length) {
  console.error(`${shown}: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(
  `${shown}: OK (the catalogue fits HomeSM's schemas; ${items} data item(s) and ${apps} app(s), each version of an app a release of its own repository, each with a label; ${withdrawn} withdrawn version(s), ${blocked} blocked; ${files} item file(s) with the SHA-256 and the length the catalogue gives, each an archive of its manifest and its files; the record agrees; nothing else)`,
);
