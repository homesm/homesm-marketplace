// The shared cases of HomeSM's Share check (contracts/share-cases/, pinned
// from the main project): every file, put alone in a community item's
// folder (an Official item's, homesm.case, for a case labelled "official"),
// gets the verdict cases.json gives it here as it does in the home, accepted
// or refused with exactly those codes. The two checks are two programs;
// these cases hold them together.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { codesOf } from '../lib/codes.mjs';
import { readItem } from '../lib/item.mjs';
import { SHARE_CASES } from '../lib/pinned.mjs';
import { contractsDir } from '../lib/tree.mjs';
import { contracts, folder, write } from './market.mjs';

const dir = join(contractsDir(), SHARE_CASES);
const list = JSON.parse(readFileSync(join(dir, 'cases.json'), 'utf8'));

test('the shared cases are a list of files with their verdicts', () => {
  assert.equal(list.format, 1);
  assert.ok(list.cases.length >= 20, `${list.cases.length} cases`);
  for (const c of list.cases) {
    assert.ok(['accepted', 'refused'].includes(c.verdict), c.file);
    assert.equal(c.verdict === 'refused', Array.isArray(c.codes) && c.codes.length > 0, c.file);
    assert.ok(c.label === undefined || c.label === 'official', c.file);
  }
  assert.ok(list.cases.filter((c) => c.label === 'official').length >= 5, 'the Official cases');
});

for (const c of list.cases) {
  test(`shared case ${c.file}${c.label ? ` (${c.label})` : ''}: ${c.verdict}${c.codes ? ` (${c.codes.join(', ')})` : ''}`, () => {
    // A community item of the account case-runner holding this file alone, or the project's own.
    // A card's and a page's item is named after the id the file gives itself, as the robot names it.
    const bytes = readFileSync(join(dir, c.file));
    const name = (/\.(card\.html|page\.json)$/.test(c.file) && /"id": "([a-z][a-z0-9_]*)"/.exec(bytes)?.[1]) || 'case';
    const id = c.label === 'official' ? 'homesm.case' : `case-runner.${name}`;
    const root = write(folder('items'), { [`${id}/${c.file}`]: bytes });
    const item = readItem(join(root, id), { contracts });
    assert.deepEqual(codesOf(item.problems), c.codes ?? [], item.problems.join('\n'));
    // Every refusal carries a code.
    for (const p of item.problems) assert.match(p, /^\[[a-z][a-z0-9_]*\] /, p);
  });
}

test('the summary names what a description looks for on the home network', () => {
  const root = write(folder('items'), { 'case-runner.case/mdns-ok.device.yaml': readFileSync(join(dir, 'mdns-ok.device.yaml')) });
  const item = readItem(join(root, 'case-runner.case'), { contracts });
  assert.deepEqual(item.problems, []);
  const lines = JSON.stringify(item);
  assert.match(lines, /Looks on the home network for: \\"_acme-plug\._tcp\\", named \\"\^acme-plug-\[0-9a-f\]\{6\}\$\\"/);
});
