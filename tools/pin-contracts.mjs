#!/usr/bin/env node
// Makes the pinned copy of HomeSM's contracts in contracts/ from the main
// project's tree, and says what the copy was made from (lib/pinned.mjs):
//
//   node tools/pin-contracts.mjs [--check]
//
// The tree is HOMESM_TREE, or ../homesm beside this repository. The copy is
// the schemas the checks read (a manifest, a device description, a rule
// document, a card, a shared page, the catalogue, and what they refer to) and the capability
// catalogue with its kinds and units, and the shared cases of HomeSM's Share
// check (contracts/share-cases/). A maintainer runs it when the main
// project's contracts change, and commits the result; nobody else needs the
// main project at all.
//
//   --check   copies nothing: exits 1 when the copy is not what this would
//             make, 0 when it is, and 0 with a line that says so when the
//             main project is not there.

import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { PINNED_FILE, SCHEMAS, SHARE_CASES, builtInIds, normalized, pinnedDigest, pinnedPlaces, readBuiltIn } from './lib/pinned.mjs';
import { BUILT_IN_FILE } from './lib/policy.mjs';
import { contractsDir, treeDir } from './lib/tree.mjs';

const args = process.argv.slice(2);
if (args.some((arg) => arg !== '--check')) {
  console.error('usage: node tools/pin-contracts.mjs [--check]');
  process.exit(2);
}
const from = join(treeDir(), 'contracts');
const to = contractsDir();
if (!existsSync(join(from, 'schemas', 'manifest.schema.json'))) {
  if (args.includes('--check')) {
    console.log(`Pinned contracts: the main project is not at ${treeDir()}, so the copy was not compared with it`);
    process.exit(0);
  }
  console.error(`The main project is not at ${treeDir()}: put it beside this repository, or set HOMESM_TREE to its folder`);
  process.exit(2);
}
const version = /^version = "([^"]+)"/m.exec(readFileSync(join(treeDir(), 'Cargo.toml'), 'utf8'))?.[1] ?? 'unknown';

if (args.includes('--check')) {
  const problems = [];
  for (const place of pinnedPlaces(from)) {
    const [a, b] = [join(from, ...place.split('/')), join(to, ...place.split('/'))];
    if (!existsSync(b)) problems.push(`contracts/${place}: is missing here`);
    else if (!normalized(readFileSync(a)).equals(normalized(readFileSync(b)))) problems.push(`contracts/${place}: is not the main project's`);
  }
  for (const place of pinnedPlaces(to)) if (!existsSync(join(from, ...place.split('/')))) problems.push(`contracts/${place}: the main project has no such file`);
  try {
    const [theirs, ours] = [builtInIds(treeDir()), [...readBuiltIn(to)].sort()];
    if (theirs.join() !== ours.join()) problems.push(`contracts/${BUILT_IN_FILE}: lists ${ours.join(', ') || 'nothing'}; the main project builds in ${theirs.join(', ')}`);
  } catch (e) {
    problems.push(`contracts/${BUILT_IN_FILE}: ${e.message}`);
  }
  if (problems.length) {
    console.error(`Pinned contracts: ${problems.length} problem(s); run node tools/pin-contracts.mjs and commit the result`);
    for (const p of problems) console.error(`  ${p}`);
    process.exit(1);
  }
  console.log(`Pinned contracts: the copy is the main project's (${pinnedPlaces(to).length} files)`);
  process.exit(0);
}

rmSync(join(to, 'schemas'), { recursive: true, force: true });
rmSync(join(to, 'capabilities'), { recursive: true, force: true });
rmSync(join(to, SHARE_CASES), { recursive: true, force: true });
for (const place of pinnedPlaces(from)) {
  const target = join(to, ...place.split('/'));
  mkdirSync(dirname(target), { recursive: true });
  writeFileSync(target, normalized(readFileSync(join(from, ...place.split('/')))));
}
const builtIn = builtInIds(treeDir());
writeFileSync(
  join(to, BUILT_IN_FILE),
  `${JSON.stringify({ format: 1, about: "The ids of the descriptions built into HomeSM, made by tools/pin-contracts.mjs. Only the project's own items carry one of them. Do not edit it by hand.", ids: builtIn }, null, 2)}
`,
);
const pinned = {
  format: 1,
  about: "A copy of what the checks read from HomeSM's contracts, made by tools/pin-contracts.mjs. Do not edit it by hand.",
  homesm: version,
  schemas: SCHEMAS,
  capabilities: readdirSync(join(to, 'capabilities')).length,
  share_cases: existsSync(join(to, SHARE_CASES)) ? readdirSync(join(to, SHARE_CASES)).length : 0,
  built_in_descriptions: builtIn.length,
  sha256: pinnedDigest(to),
};
writeFileSync(join(to, PINNED_FILE), `${JSON.stringify(pinned, null, 2)}\n`);
console.log(`Pinned contracts: ${pinnedPlaces(to).length} files of HomeSM ${version} copied into contracts/ (${pinned.sha256.slice(0, 12)})`);
