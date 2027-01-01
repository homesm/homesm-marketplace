#!/usr/bin/env node
// Checks what holds for the repository as a whole (lib/rules.mjs):
//
//   node tools/check-rules.mjs [<repository folder>]
//
// 1. The workflow files parse and keep a stranger's pull request, form or
//    release away from everything it could misuse: no secret, no sign-in, no
//    cache; no text a stranger wrote and no expression in a script; read-only
//    rights unless a job says otherwise; every action pinned to a commit;
//    what reads a submission runs the main branch's tools and nothing of the
//    submission; a job that may write runs no package and no Node program,
//    for the branch main only.
// 2. No file holds an old name of the project, in any case.
// 3. No file holds a wrong form of the name.
//
// The folder is this repository when none is given. Exits 1 with every
// problem, 2 when it was called wrongly.

import { existsSync, statSync } from 'node:fs';
import { resolve } from 'node:path';
import { rulesProblems } from './lib/rules.mjs';
import { repoRoot } from './lib/tree.mjs';

const args = process.argv.slice(2);
if (args.length > 1 || args.some((arg) => arg.startsWith('--'))) {
  console.error('usage: node tools/check-rules.mjs [<repository folder>]');
  process.exit(2);
}
const root = args.length ? resolve(args[0]) : repoRoot;
if (!existsSync(root) || !statSync(root).isDirectory()) {
  console.error(`${root} is not a folder`);
  process.exit(2);
}

const { problems, workflows, writing, reading, read } = rulesProblems(root);
if (problems.length) {
  console.error(`Rules: ${problems.length} problem(s)`);
  for (const p of problems) console.error(`  ${p}`);
  process.exit(1);
}
console.log(
  `Rules: ${workflows} workflow file(s) with no secret, no cache and no sign-in, ${reading} job(s) that read a pull request with the main branch's tools, ${writing} job(s) that may write and run git and gh alone; ${read} file(s) read for old names and wrong forms: OK`,
);
