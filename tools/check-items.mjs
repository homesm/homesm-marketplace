#!/usr/bin/env node
// Checks every item of this repository as a pull request's is checked
// (lib/item.mjs), and then what must hold across items: a device
// description's id is in one item only.
//
//   node tools/check-items.mjs [--reach]
//
//   --reach   also print, for every item, what it reaches and does, as the
//             summary of a pull request would.
//
// HomeSM's contracts are read from the pinned copy (contracts/). Exits 0
// when nothing is wrong, 1 with every problem, 2 when the pinned copy is not
// whole.

import { loadContracts, repoRoot } from './lib/contracts.mjs';
import { readAll } from './lib/site.mjs';

const args = process.argv.slice(2);
if (args.some((arg) => arg !== '--reach')) {
  console.error('usage: node tools/check-items.mjs [--reach]');
  process.exit(2);
}
let contracts;
try {
  contracts = loadContracts();
} catch (e) {
  console.error(e.message);
  process.exit(2);
}

const { items, problems } = readAll({ root: repoRoot, contracts });
for (const item of items) {
  if (item.problems.length) continue;
  console.log(`items/${item.id}: OK (${item.kind}, ${item.files.length} file(s), ${item.official ? 'official' : 'community'}; ${JSON.stringify(item.meta.name)})`);
  if (args.includes('--reach')) for (const part of item.reach) for (const line of part.lines) console.log(`    ${part.title}: ${line}`);
}
if (problems.length) {
  console.error(`Items: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(`Items: ${items.length} checked: OK`);
