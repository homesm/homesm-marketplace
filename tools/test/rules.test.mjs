// The rules for the repository as a whole (lib/rules.mjs): what a workflow
// may do with a stranger's pull request or form and with a right to write,
// and that none names a secret.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { repoRoot } from '../lib/contracts.mjs';
import { rulesProblems } from '../lib/rules.mjs';
import { folder, write } from './market.mjs';

const workflow = (name) => readFileSync(join(repoRoot, '.github', 'workflows', name), 'utf8');
/** A repository with this repository's workflows, each changed by `edit`. */
function withWorkflows(edit = {}) {
  const root = folder('rules');
  for (const name of ['check.yml', 'publish.yml', 'releases.yml', 'share.yml']) {
    const text = workflow(name);
    const changed = edit[name] ? edit[name](text) : text;
    assert.notEqual(edit[name] ? changed : null, text, `${name}: the edit changed nothing`);
    write(root, { [`.github/workflows/${name}`]: changed });
  }
  return root;
}
const problemsOf = (edit) => rulesProblems(withWorkflows(edit)).problems.join('\n');

test("this repository's own workflows pass", () => {
  const { problems, workflows, writing, reading } = rulesProblems(withWorkflows());
  assert.deepEqual(problems, []);
  assert.deepEqual([workflows, writing, reading], [4, 6, 1]);
  assert.deepEqual(rulesProblems(repoRoot).problems, []);
});

test('no workflow gives a pull request rights, a secret, a sign-in, a cache or a key', () => {
  assert.match(problemsOf({ 'check.yml': (t) => t.replace('  pull_request:\n', '  pull_request_target:\n') }), /runs on pull_request_target, which gives a pull request's code the repository's own rights/);
  assert.match(problemsOf({ 'publish.yml': (t) => t.replace('  workflow_dispatch:', '  workflow_run:\n    workflows: [check]\n  workflow_dispatch:') }), /runs on workflow_run, which gives a pull request's code the repository's own rights/);
  assert.match(problemsOf({ 'check.yml': (t) => t.replace('AUTHOR_ID: ${{ github.event.pull_request.user.id }}', 'AUTHOR_ID: ${{ secrets.SOME_TOKEN }}') }), /check.yml: names a secret; this repository has none/);
  assert.match(problemsOf({ 'publish.yml': (t) => t.replace('      contents: write\n', '      contents: write\n      id-token: write\n') }), /job publish: asks for a sign-in \(id-token\); nothing here signs in anywhere/);
  assert.match(problemsOf({ 'check.yml': (t) => t.replace("          node-version: 24\n\n      - name: Install the main branch's", "          node-version: 24\n          cache: npm\n\n      - name: Install the main branch's") }), /sets up Node.js with a cache/);
  assert.match(problemsOf({ 'publish.yml': (t) => t.replace('          basic=$(', '          curl "$ACTIONS_ID_TOKEN_REQUEST_URL"\n          basic=$(') }), /asks for a sign-in by hand/);
  assert.match(problemsOf({ 'publish.yml': (t) => t.replace('node tools/build-site.mjs "$@"', 'node tools/build-site.mjs "$@" --kms alias/release') }), /names a key, a key service/);
  assert.match(problemsOf({ 'publish.yml': (t) => t.replace('permissions:\n  contents: read\n', 'permissions:\n  contents: write\n') }), /the workflow's own permissions must be exactly "contents: read"/);
  assert.match(problemsOf({ 'check.yml': (t) => t.replace('actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1', 'actions/checkout@v7') }), /uses actions\/checkout@v7, which is not pinned to a commit/);
});

test('the job that reads a submission runs the main branch\'s tools and nothing of the submission', () => {
  const step = 'node base/tools/check-submission.mjs "$@"';
  const instead = (run) => ({ 'check.yml': (t) => t.replace(step, run) });
  assert.match(problemsOf(instead('node submission/tools/check-submission.mjs "$@"')), /runs submission\/tools\/check-submission.mjs, a file of the submission/);
  assert.match(problemsOf(instead('node tools/check-submission.mjs "$@"')), /runs tools\/check-submission.mjs; the job that reads a submission runs the main branch's copy of the tools/);
  assert.match(problemsOf(instead('sh submission/tools/check.sh')), /a file of the submission/);
  assert.match(problemsOf(instead('cd submission && node ../base/tools/check-submission.mjs "$@"')), /starts or enters something of submission/);
  assert.match(problemsOf(instead('./submission/run.sh')), /starts or enters something of submission/);
  assert.match(problemsOf({ 'check.yml': (t) => t.replace('npm ci --prefix base --ignore-scripts --no-audit --no-fund', 'npm ci --prefix submission --no-audit') }), /installs only the main branch's packages/);
  assert.match(problemsOf({ 'check.yml': (t) => t.replace('npm ci --prefix base --ignore-scripts --no-audit --no-fund', 'npm ci --prefix base --no-audit') }), /without their scripts/);
  // It compares the whole checkout: it never says that the submission is a folder someone works in.
  assert.match(problemsOf(instead('node base/tools/check-submission.mjs "$@" --working-folder')), /gives --working-folder; a pull request's checkout is compared whole/);
  // It never writes.
  assert.match(problemsOf({ 'check.yml': (t) => t.replace('    timeout-minutes: 15\n', '    timeout-minutes: 15\n    permissions:\n      contents: write\n') }), /may write, in a workflow that runs on a pull request/);
  // The job that runs the pull request's own copy runs for a maintainer's change only.
  assert.match(problemsOf({ 'check.yml': (t) => t.replace("    if: needs.submission.outputs.repository_change == 'true'\n", '') }), /runs the pull request's own copy of the repository without the job that reads the submission having passed it/);
  // Without a job that keeps the submission apart, there is no check to trust.
  assert.match(problemsOf({ 'check.yml': (t) => t.replaceAll('path: submission', 'path: pr') }), /no workflow reads a submission apart from the tools|runs the pull request's own copy/);
});

test("a job that may write runs git and GitHub's command line alone, for the branch main only", () => {
  const push = 'sh tools/publish-branch.sh built "$REMOTE" "$FROM"';
  assert.match(problemsOf({ 'publish.yml': (t) => t.replace("    needs: build\n    if: github.ref == 'refs/heads/main'\n", '    needs: build\n') }), /job publish: may write, and is not held to the branch main/);
  assert.match(problemsOf({ 'publish.yml': (t) => t.replace(push, `npm ci && ${push}`) }), /runs npm in a job that may write/);
  assert.match(problemsOf({ 'publish.yml': (t) => t.replace(push, `node tools/build-site.mjs --issued 1 && ${push}`) }), /runs a Node program in a job that may write/);
  assert.match(
    problemsOf({ 'publish.yml': (t) => t.replace('      - name: Fetch the published folder the build job made\n        uses: actions/download-artifact@', '      - name: Fetch the published folder the build job made\n        uses: someone/download-artifact@') }),
    /uses someone\/download-artifact@.* and may write; a writing job uses GitHub's own actions/,
  );
});

test("a job may run this repository's own workflow in place of steps, and no other that is not pinned", () => {
  const calls = 'uses: ./.github/workflows/publish.yml';
  for (const name of ['share.yml', 'releases.yml']) {
    const refused = (edit, why) => assert.match(problemsOf({ [name]: edit }), why);
    refused((t) => t.replace(calls, 'uses: homesm/other/.github/workflows/publish.yml@main'), /job publish: uses homesm\/other\/.*@main, which is not pinned to a commit/);
    refused((t) => t.replace(calls, 'uses: ./../publish.yml'), /job publish: uses .\/..\/publish.yml, which is not pinned to a commit/);
    refused((t) => t.replace(calls, `${calls}\n    secrets: inherit`), /names a secret/);
    refused((t) => t.replace("if: github.ref == 'refs/heads/main' && needs.look.outputs.changed", 'if: needs.look.outputs.changed').replace("if: github.ref == 'refs/heads/main' && needs.check.outputs.changed", 'if: needs.check.outputs.changed'), /job publish: may write, and is not held to the branch main/);
  }
  // Never for a pull request: it would be the pull request's own copy.
  assert.match(problemsOf({ 'check.yml': (t) => `${t.trimEnd()}\n\n  more:\n    ${calls}\n` }), /job more: runs the pull request's own copy of the repository/);
});

test('a form is read as data, by a job that can do nothing', () => {
  // What a stranger wrote is named nowhere, and no value is written into a script.
  for (const name of ['title', 'body']) assert.match(problemsOf({ 'share.yml': (t) => t.replace('          COMMUNITY: ${{ steps.community.outputs.folder }}\n', `          COMMUNITY: \${{ steps.community.outputs.folder }}\n          TEXT: \${{ github.event.issue.${name} }}\n`) }), new RegExp(`share.yml: names a text a stranger wrote \\(github.event.issue.${name}\\)`));
  assert.match(problemsOf({ 'share.yml': (t) => t.replace('answer.sh --failed "$NUMBER"', 'answer.sh --failed "${{ github.event.issue.number }}"') }), /holds an expression in its script; a value reaches a script as a variable/);
  // The job that reads it may not write, and the job that writes runs none of the tools that read it.
  assert.match(problemsOf({ 'share.yml': (t) => t.replace('      contents: read\n      # To count the forms the account has open.\n      issues: read\n', '      contents: read\n      issues: write\n') }), /share.yml: job check, .*in a job that may write/);
  assert.match(problemsOf({ 'share.yml': (t) => t.replace('run: sh tools/answer.sh robot', 'run: node tools/robot.mjs form') }), /runs a Node program in a job that may write/);
  // A job writes contents or issues, and nothing else.
  assert.match(problemsOf({ 'share.yml': (t) => t.replace('      contents: write\n      issues: write\n', '      contents: write\n      packages: write\n') }), /may write packages; a job here writes contents or issues/);
  // No other trigger, and no checkout of the branch the community's data is on.
  assert.match(problemsOf({ 'share.yml': (t) => t.replace('on:\n  issues:', 'on:\n  issue_comment:\n  issues:') }), /share.yml: runs on issue_comment; a workflow of this repository runs on/);
  assert.match(problemsOf({ 'share.yml': (t) => t.replace('          persist-credentials: false\n', '          persist-credentials: false\n          ref: community\n') }), /checks out community; a job works in the branch main/);
});

test('no workflow names a secret', () => {
  // The job that publishes has the token of its own run; a secret has no place in any job, however it is named.
  const named = (file, from, to) => assert.match(problemsOf({ [file]: (t) => t.replace(from, to) }), new RegExp(`${file}: names a secret; this repository has none, and a job's token is github.token`));
  const env = '          COMMUNITY: ${{ steps.community.outputs.folder }}\n';
  for (const secret of ['secrets.ANY', 'secrets.GITHUB_TOKEN', "secrets['ANY']", 'SECRETS.ANY', 'toJSON(secrets)']) {
    named('publish.yml', env, `${env}          MORE: \${{ ${secret} }}\n`);
    named('share.yml', env, `${env}          MORE: \${{ ${secret} }}\n`);
  }
  named('publish.yml', 'TOKEN: ${{ github.token }}', 'TOKEN: ${{ secrets.PUSH_TOKEN }}');
  named('releases.yml', 'jobs:\n', 'jobs:\n  more:\n    uses: homesm/other/.github/workflows/x.yml@3d3c42e5aac5ba805825da76410c181273ba90b1\n    secrets: inherit\n');
});

test('old names and wrong forms of the name stay out', () => {
  const root = write(withWorkflows(), { 'notes.md': ['s', 'mhome and home-sm', '.example'].join('') });
  const problems = rulesProblems(root).problems.join('\n');
  assert.match(problems, /notes.md:1: holds an old name of the project/);
  assert.match(problems, /notes.md:1: holds a wrong form of the name/);
});
