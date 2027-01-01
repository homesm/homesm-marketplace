// What holds for the repository as a whole (tools/check-rules.mjs):
//
// 1. The workflow files parse, and keep a stranger's pull request, form or
//    release away from everything it could misuse:
//    - a workflow runs on the triggers of TRIGGERS only; none runs on
//      workflow_run or pull_request_target, which give a pull request's code
//      the repository's own rights;
//    - no workflow names a text a stranger wrote (a title, a body, a branch's
//      name, a comment), and no script holds an expression ${{ }}: a value
//      reaches a script as a variable, never as a part of it;
//    - no workflow names a secret: this repository has none, and a job that
//      needs a token uses the one GitHub makes for its run (github.token);
//    - no workflow uses a cache, which one run could poison for the next;
//    - no job asks for a sign-in (id-token);
//    - every workflow's own permissions are `contents: read` and nothing
//      else; a job that asks for more is a writing job, and may write
//      contents or issues;
//    - every action is pinned to a commit. A job may run another workflow of
//      this repository in place of steps, which is held to these rules itself;
//    - in a workflow that runs on a pull request no job writes, and the job
//      that reads the submission (it checks it out into `submission/`) runs
//      programs from the main branch's copy in `base/` only: its tools are
//      named `base/tools/...`, its packages are installed for `base` from the
//      lock file without their scripts, and nothing is started from
//      `submission/`;
//    - a job that checks out anything checks out the branch main, but the two
//      of a pull request: no job checks out the branches of data, which are
//      fetched as data (tools/fetch-published.sh);
//    - a writing job uses GitHub's own actions only, and runs no package
//      manager and no Node program: it hands git, or GitHub's command line,
//      what a job without rights made; and it runs for the branch main only
//      (if: github.ref == 'refs/heads/main');
//    - packages are installed from the lock file without their scripts.
// 2. No file holds an old name of the project, in any case.
// 3. No file holds a wrong form of the name: the brand as a domain that is
//    not the project's, the brand domain with a placeholder's ending, a
//    placeholder with the brand in it, or the paid service under its old
//    word. (homesm.sim, an id, is not a domain.)
//
// Rules 2 and 3 read every file of the repository but *.pem and binary
// files, as git lists them (.gitignore leaves out node_modules/ and out/).
// Their patterns are written in pieces, so that this file passes them.

import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import yaml from 'js-yaml';

const SKIP = new Set(['.git', 'node_modules', 'out']);

// 2. The old names, in any case.
export const OLD_NAMES = /s[m]home|h[o]meao|k[o]tanahome/i;
// 3. The wrong forms.
export const WRONG_FORMS = /(my)?homesm[.](com|si)([^a-z0-9]|$)|home-sm[.](si|example|test)([^a-z0-9]|$)|homesm[.](example|test)([^a-z0-9]|$)|homesm-homes[.](example|test)|homesm-c[l]oud/i;

const walk = (dir, skip = new Set()) =>
  !existsSync(dir)
    ? []
    : readdirSync(dir).flatMap((name) => {
        if (skip.has(name)) return [];
        const path = join(dir, name);
        return statSync(path).isDirectory() ? walk(path, skip) : [path];
      });

/** The lines of a step's script as the shell reads them: a line that ends in "\" goes on in the next. */
const shellLines = (run) =>
  run
    .replace(/\\\r?\n/g, ' ')
    .split(/\r?\n/)
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line !== '' && !line.startsWith('#'));

/** The commands of a shell line, each as its words. */
const commandsOf = (line) =>
  line
    .split(/\s*(?:;|&&|\|\||\||\$\(|`)\s*/)
    .map((command) => command.replace(/^(if|then|else|elif|do|while|until|!|\{|\()\s+/g, '').split(' ').filter(Boolean))
    .filter((words) => words.length > 0);

const INTERPRETERS = new Set(['sh', 'bash', 'dash', 'zsh', 'node', 'nodejs', 'python', 'python3', 'perl', 'ruby', 'deno', 'bun', 'source', '.', 'exec', 'env', 'xargs']);
const MANAGERS = new Set(['npm', 'npx', 'yarn', 'pnpm', 'corepack', 'pip', 'pip3', 'gem', 'cargo', 'go']);
/** What a workflow of this repository may run on. */
const TRIGGERS = new Set(['pull_request', 'push', 'schedule', 'workflow_call', 'workflow_dispatch', 'issues']);
/** What gives a pull request's code the repository's own rights. */
const GIVES_RIGHTS = new Set(['pull_request_target', 'workflow_run']);
/** What a stranger writes, as an event carries it. */
const STRANGERS_TEXT = /github\.event\.(issue|pull_request|comment|review|discussion)\.(title|body)\b|github\.event\.comment\b|github\.event\.changes\b|\bhead_ref\b|head\.(ref|label)\b|head\.repo\.(name|description|homepage|default_branch)\b|toJSON\(\s*github(\.event)?\s*\)/i;
/** Another workflow of this repository, which a job runs. */
const OWN_WORKFLOW = /^\.\/\.github\/workflows\/[A-Za-z0-9_-]+\.yml$/;
const SUBMISSION = /(^|[=:"'])(\.\/)?submission(\/|$)/;

/**
 * Checks the repository at `root`. Returns `{ problems, workflows, writing,
 * reading, read }`: every problem, and what was looked at: the workflow
 * files, the jobs that write, the jobs that read a submission, the files read
 * for names.
 */
export function rulesProblems(root) {
  const problems = [];
  const shown = (file) => relative(root, file).split(sep).join('/');

  // 1. Workflows.
  const workflows = walk(join(root, '.github', 'workflows')).filter((f) => /\.ya?ml$/.test(f));
  let writing = 0;
  let reading = 0;
  for (const file of workflows) {
    const text = readFileSync(file, 'utf8');
    let doc;
    try {
      doc = yaml.load(text);
    } catch (e) {
      problems.push(`${shown(file)}: ${String(e.message).split('\n')[0]}`);
      continue;
    }
    if (!doc || typeof doc !== 'object' || !doc.jobs || typeof doc.jobs !== 'object') {
      problems.push(`${shown(file)}: has no jobs`);
      continue;
    }
    const events = typeof doc.on === 'string' ? [doc.on] : Array.isArray(doc.on) ? doc.on : Object.keys(doc.on ?? {});
    for (const event of events) if (!TRIGGERS.has(event)) problems.push(`${shown(file)}: runs on ${event}${GIVES_RIGHTS.has(event) ? ", which gives a pull request's code the repository's own rights" : ''}; a workflow of this repository runs on ${[...TRIGGERS].join(', ')}`);
    const onPullRequest = events.includes('pull_request');
    // Outside comments: a secret, a key, a sign-in, a cache.
    const code = text
      .split('\n')
      .filter((line) => !line.trim().startsWith('#'))
      .join('\n');
    if (STRANGERS_TEXT.test(code)) problems.push(`${shown(file)}: names a text a stranger wrote (${STRANGERS_TEXT.exec(code)[0]}); a program reads it as data from the event's file`);
    if (/\bsecrets\b/i.test(code)) problems.push(`${shown(file)}: names a secret; this repository has none, and a job's token is github.token`);
    if (/ACTIONS_ID_TOKEN/.test(code)) problems.push(`${shown(file)}: asks for a sign-in by hand (ACTIONS_ID_TOKEN); nothing here signs in anywhere`);
    if (/--kms\b|--keys?\b|\bkms\b|aws-actions\/|\baws\s+(s3|kms|sts)\b/i.test(code)) problems.push(`${shown(file)}: names a key, a key service or a cloud's command line; no workflow here uses a key, and nothing is uploaded to a cloud`);
    const own = doc.permissions;
    if (!own || typeof own !== 'object' || Object.keys(own).join() !== 'contents' || own.contents !== 'read') {
      problems.push(`${shown(file)}: the workflow's own permissions must be exactly "contents: read"`);
    }

    for (const [job, definition] of Object.entries(doc.jobs)) {
      const where = `${shown(file)}: job ${job}`;
      const permissions = definition?.permissions ?? own ?? {};
      const writes = permissions === 'write-all' || (typeof permissions === 'object' && Object.values(permissions).includes('write'));
      const steps = Array.isArray(definition?.steps) ? definition.steps : [];
      if (permissions === 'write-all' || 'id-token' in permissions) problems.push(`${where}: asks for a sign-in (id-token); nothing here signs in anywhere`);
      if (typeof permissions === 'object') {
        for (const [name, right] of Object.entries(permissions)) if (right === 'write' && !['contents', 'issues'].includes(name)) problems.push(`${where}: may write ${name}; a job here writes contents or issues`);
      }
      const ownWorkflow = OWN_WORKFLOW.test(definition?.uses ?? '');
      const used = [definition?.uses, ...steps.map((step) => step?.uses)].filter((uses) => typeof uses === 'string');
      for (const uses of used) {
        if (ownWorkflow && uses === definition.uses) continue;
        if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.\/-]+@[0-9a-f]{40}$/.test(uses)) problems.push(`${where}: uses ${uses}, which is not pinned to a commit`);
        if (/^actions\/cache(\/|@)/.test(uses)) problems.push(`${where}: uses a cache; one run could poison it for the next`);
        if (writes && !/^actions\//.test(uses)) problems.push(`${where}: uses ${uses} and may write; a writing job uses GitHub's own actions (actions/...) only`);
      }
      for (const step of steps) {
        if (typeof step?.uses === 'string' && /^actions\/checkout@/.test(step.uses) && step.with?.ref !== undefined && step.with.ref !== 'main' && !(onPullRequest && step.with.path === 'base')) problems.push(`${where}: checks out ${step.with.ref}; a job works in the branch main, and reads the branches of data as data (tools/fetch-published.sh)`);
        if (typeof step?.uses === 'string' && /^actions\/setup-node@/.test(step.uses) && step.with && 'cache' in step.with && step.with.cache !== '') {
          problems.push(`${where}: sets up Node.js with a cache; no workflow of this repository uses one`);
        }
      }
      const readsSubmission = steps.some((step) => typeof step?.uses === 'string' && /^actions\/checkout@/.test(step.uses) && step.with?.path === 'submission');
      if (writes) writing += 1;
      if (readsSubmission) reading += 1;
      if (writes && !(typeof definition?.if === 'string' && /github\.ref\s*==\s*'refs\/heads\/main'/.test(definition.if))) {
        problems.push(`${where}: may write, and is not held to the branch main (if: github.ref == 'refs/heads/main')`);
      }
      if (onPullRequest && writes) problems.push(`${where}: may write, in a workflow that runs on a pull request`);
      if (readsSubmission && writes) problems.push(`${where}: reads a submission and may write`);
      if (onPullRequest && !readsSubmission) {
        // A job of a pull request's workflow that does not keep the
        // submission apart runs the pull request's own copy of everything:
        // it is one that runs only for a maintainer's change, after the
        // job that read the submission said so.
        const needs = [definition?.needs].flat().filter(Boolean);
        const gated = needs.some((n) => doc.jobs[n] && (doc.jobs[n].steps ?? []).some((s) => s?.with?.path === 'submission')) && typeof definition?.if === 'string' && /repository_change\s*==\s*'true'/.test(definition.if);
        const runsCode = ownWorkflow || steps.some((step) => typeof step?.run === 'string');
        if (runsCode && !gated) problems.push(`${where}: runs the pull request's own copy of the repository without the job that reads the submission having passed it as a maintainer's change (needs that job, if: its repository_change == 'true')`);
      }

      for (const step of steps) {
        if (typeof step?.run !== 'string') continue;
        const at = `${where}, step "${step.name ?? step.run.split('\n')[0]}"`;
        if (readsSubmission && typeof step['working-directory'] === 'string' && SUBMISSION.test(step['working-directory'])) {
          problems.push(`${at}: works inside submission/; the submission is read as data, from outside`);
        }
        if (step.run.includes('${{')) problems.push(`${at}: holds an expression in its script; a value reaches a script as a variable (env:)`);
        for (const line of shellLines(step.run)) {
          for (const words of commandsOf(line)) {
            const [first] = words;
            const manager = words.find((word) => MANAGERS.has(word));
            if (readsSubmission && words.includes('--working-folder')) problems.push(`${at}: gives --working-folder; a pull request's checkout is compared whole, node_modules/ and out/ included`);
            if (!readsSubmission && manager === 'npm' && !(words.includes('ci') && words.includes('--ignore-scripts'))) problems.push(`${at}: runs npm; packages are installed from the lock file and without their scripts: npm ci --ignore-scripts`);
            if (writes) {
              if (manager) problems.push(`${at}: runs ${manager} in a job that may write; such a job installs and runs no package`);
              if (first === 'node' || first === 'nodejs' || words.some((w) => /\.mjs$/.test(w))) problems.push(`${at}: runs a Node program in a job that may write; such a job runs git and GitHub's command line alone`);
            }
            if (!readsSubmission) continue;
            if (SUBMISSION.test(first) || first === 'cd' && SUBMISSION.test(words[1] ?? '')) problems.push(`${at}: starts or enters something of submission/; the submission is read as data`);
            if (INTERPRETERS.has(first)) {
              const program = words.slice(1).find((word) => !word.startsWith('-'));
              if (program !== undefined && SUBMISSION.test(program)) problems.push(`${at}: runs ${program}, a file of the submission; nothing of a submission is run`);
              if ((first === 'node' || first === 'sh' || first === 'bash') && program !== undefined && /(^|\/)tools\//.test(program) && !program.startsWith('base/tools/')) {
                problems.push(`${at}: runs ${program}; the job that reads a submission runs the main branch's copy of the tools, base/tools/...`);
              }
            }
            if (manager === 'npm') {
              const ok = words.includes('ci') && words.includes('--ignore-scripts') && (words.join(' ').includes('--prefix base') || step['working-directory'] === 'base');
              if (!ok) problems.push(`${at}: runs npm; the job that reads a submission installs only the main branch's packages, from its lock file and without their scripts: npm ci --prefix base --ignore-scripts`);
            } else if (manager) problems.push(`${at}: runs ${manager}; the job that reads a submission installs nothing but the main branch's packages`);
          }
        }
      }
    }
  }
  if (workflows.length && reading === 0) problems.push('.github/workflows: no workflow reads a submission apart from the tools that check it (a checkout with path: submission)');

  // 2 and 3. Names.
  let read = 0;
  for (const file of walk(root, SKIP)) {
    if (file.endsWith('.pem')) continue;
    const bytes = readFileSync(file);
    if (bytes.includes(0)) continue;
    read += 1;
    bytes
      .toString('utf8')
      .split('\n')
      .forEach((line, i) => {
        if (OLD_NAMES.test(line)) problems.push(`${shown(file)}:${i + 1}: holds an old name of the project`);
        if (WRONG_FORMS.test(line)) problems.push(`${shown(file)}:${i + 1}: holds a wrong form of the name`);
      });
  }
  return { problems, workflows: workflows.length, writing, reading, read };
}
