#!/usr/bin/env node
// Builds the published folder, out/site or the folder given with --out:
// exactly what the branch `published` holds and homes read.
//
//   catalogue.json                              the catalogue, a plain file
//   items/<id>/<version>/<id>-<version>.tar     every data item's file, and the one of the
//                                               version before it
//   record.json                                 the record of everything ever published
//
//   node tools/build-site.mjs --issued <seconds> (--published <folder> | --first) [--community <folder>]
//        [--base <address>] [--out <folder>]
//
//   --issued     when the catalogue is made, in seconds since 1970. The build
//                reads no clock: the same contents, the same folder published
//                before and the same settings give the same bytes.
//   --published  the folder published before, for its items' files and its
//                record (record.json): from that the build numbers the
//                versions and knows each item's author. The folder holds a
//                record, or the build stops.
//   --first      nothing was published yet: there is no such folder. One of
//                the two is given, so that a record that could not be
//                fetched is never taken for "nothing was published": a build
//                from an empty record would number every item 1.0.0 again.
//   --community  the content of the branch community: what everyone shared,
//                with who shared it. Left out while that branch does not
//                exist.
//   --base       the address homes read the folder at, the branch
//                `published` on GitHub when left out (CATALOGUE_BASE,
//                lib/policy.mjs).
//
// Every item is checked first. A problem of the project's own items or lists
// stops the build, and nothing is written; a problem of a community item
// leaves that item out, with a line that says so. No service is asked for
// anything. It reads the items as data and runs nothing of them.
//
// The folder is emptied first. So the build takes only a folder that does not
// exist, is empty, or holds the catalogue.json of an earlier build; it stops
// at any other folder, and at the repository itself or a folder above it
// (lib/output.mjs).
//
// Exits 0 when the folder is built, 1 with the problems, 2 when it was called
// wrongly or may not write into the folder.

import { existsSync } from 'node:fs';
import { join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadContracts, repoRoot } from './lib/contracts.mjs';
import { outputProblem } from './lib/output.mjs';
import { CATALOGUE_BASE } from './lib/policy.mjs';
import { buildSite, settingProblems } from './lib/site.mjs';

const usage = `usage: node tools/build-site.mjs --issued <seconds> (--published <folder> | --first) [--community <folder>]
       [--base <address>] [--out <folder>]`;
const wrongly = (message) => {
  console.error(`${message}\n${usage}`);
  process.exit(2);
};

let values;
try {
  ({ values } = parseArgs({
    options: {
      issued: { type: 'string' },
      published: { type: 'string' },
      first: { type: 'boolean' },
      community: { type: 'string' },
      base: { type: 'string' },
      out: { type: 'string' },
    },
    strict: true,
  }));
} catch (e) {
  wrongly(e.message);
}
if (values.issued === undefined) wrongly('--issued is needed: the time the catalogue is made, in seconds since 1970');
if (!/^\d{1,15}$/.test(values.issued)) wrongly('--issued must be a whole number');
const issued = Number(values.issued);
const base = values.base ?? CATALOGUE_BASE;
const settings = settingProblems({ base, issued });
if (settings.length) wrongly(settings.join('\n'));

if ((values.published === undefined) === (values.first !== true)) wrongly('one of --published <folder> and --first is needed: the folder published before, or the word that nothing was');
if (values.published !== undefined && !existsSync(values.published)) wrongly(`--published: ${values.published} is not a folder`);
if (values.community !== undefined && !existsSync(values.community)) wrongly(`--community: ${values.community} is not a folder`);

const out = values.out === undefined ? join(repoRoot, 'out', 'site') : resolve(values.out);
const shown = (relative(process.cwd(), out) || out).replaceAll('\\', '/');
const refused = outputProblem(out, repoRoot);
if (refused) {
  console.error(`The published folder was not built: ${shown} ${refused}`);
  process.exit(2);
}

let contracts;
try {
  contracts = loadContracts();
} catch (e) {
  console.error(e.message);
  process.exit(2);
}

const { problems, leftOut, items, apps, withdrawn, blocked, files, changes } = buildSite({
  root: repoRoot,
  community: values.community === undefined ? undefined : resolve(values.community),
  contracts,
  published: values.published === undefined ? undefined : resolve(values.published),
  out,
  base,
  issued,
});
if (problems.length) {
  console.error(`The published folder was not built: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
for (const change of changes) console.log(`Publishes: ${change}`);
// On one line each: what is said of an item can quote its author.
for (const left of leftOut) console.log(`Left out: ${left.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' ')}`);
console.log(`Site: ${items} data item(s), ${apps} app(s), ${withdrawn} withdrawn version(s), ${blocked} blocked, ${files.length} file(s) under ${base}, in ${shown}; ${leftOut.length} left out; ${changes.length} change(s) to what was published before`);
