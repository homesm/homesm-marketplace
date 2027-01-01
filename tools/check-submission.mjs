#!/usr/bin/env node
// Checks a pull request and prints the summary for the person who merges
// (lib/submission.mjs; REVIEWING.md, "What the reviewer reads").
//
//   node tools/check-submission.mjs --submission <folder> --author-id <number> --author-login <login>
//        [--base <folder>] [--published <folder>] [--commit <sha>]
//        [--summary <file>] [--github-output <file>] [--working-folder]
//
//   --submission        the tree as it would be after the merge. It is read
//                       as data: nothing of it is run or installed.
//   --base              the main branch's checkout, whose tools these are;
//                       this repository when left out.
//   --author-id, --author-login
//                       the account that opened the pull request, as GitHub
//                       itself names it: its permanent number and its login.
//   --published         the folder published before, for its record
//                       (record.json); left out before the first publishing.
//                       A folder that is given holds a record, or the check
//                       fails.
//   --commit            the commit the summary describes.
//   --summary           also write the summary to this file as a page shows it
//                       (in a workflow, the job's summary): the whole of it
//                       in one block of plain text, so that nothing an
//                       author wrote is formatted.
//   --working-folder    the submission is a folder someone works in, on a
//                       PC: its node_modules/ and out/ are passed over. No
//                       workflow gives it: a pull request's checkout is
//                       compared whole.
//   --github-output     write `repository_change=true|false` to this file:
//                       whether the pull request changes anything outside
//                       items/.
//
// HomeSM's contracts are read from the base's pinned copy (contracts/).
// Exits 0 when nothing is wrong, 1 with the problems, 2 when it was called
// wrongly. The summary is printed either way.

import { appendFileSync, existsSync, statSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadContracts, repoRoot } from './lib/contracts.mjs';
import { ACCOUNT_LOGIN } from './lib/names.mjs';
import { checkSubmission, fencedSummary } from './lib/submission.mjs';

const usage = `usage: node tools/check-submission.mjs --submission <folder> --author-id <number> --author-login <login>
       [--base <folder>] [--published <folder>] [--commit <sha>] [--summary <file>] [--github-output <file>] [--working-folder]`;
const wrongly = (message) => {
  console.error(`${message}\n${usage}`);
  process.exit(2);
};

let values;
try {
  ({ values } = parseArgs({
    options: {
      submission: { type: 'string' },
      base: { type: 'string' },
      published: { type: 'string' },
      'author-id': { type: 'string' },
      'author-login': { type: 'string' },
      commit: { type: 'string' },
      summary: { type: 'string' },
      'github-output': { type: 'string' },
      'working-folder': { type: 'boolean' },
    },
    strict: true,
  }));
} catch (e) {
  wrongly(e.message);
}
if (values.submission === undefined) wrongly('--submission is needed: the tree as it would be after the merge');
const submission = resolve(values.submission);
if (!existsSync(submission) || !statSync(submission).isDirectory()) wrongly(`${values.submission} is not a folder`);
if (!/^[1-9]\d{0,15}$/.test(values['author-id'] ?? '')) wrongly('--author-id is needed: the number of the account that opened the pull request');
if (!ACCOUNT_LOGIN.test(values['author-login'] ?? '')) wrongly('--author-login is needed: the login of the account that opened the pull request');
if (values.published !== undefined && (!existsSync(values.published) || !statSync(values.published).isDirectory())) wrongly(`--published: ${values.published} is not a folder`);
const base = values.base === undefined ? repoRoot : resolve(values.base);

let contracts;
try {
  contracts = loadContracts(join(base, 'contracts'));
} catch (e) {
  console.error(e.message);
  process.exit(2);
}

const { problems, summary, repositoryChange } = checkSubmission({
  base,
  submission,
  published: values.published === undefined ? undefined : resolve(values.published),
  author: { id: Number(values['author-id']), login: values['author-login'] },
  commit: values.commit,
  contracts,
  workingFolder: values['working-folder'] === true,
});
process.stdout.write(summary);
if (values.summary !== undefined) writeFileSync(values.summary, fencedSummary(summary));
if (values['github-output'] !== undefined) appendFileSync(values['github-output'], `repository_change=${repositoryChange}\n`);
process.exit(problems.length ? 1 : 0);
