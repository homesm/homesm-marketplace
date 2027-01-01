// Runs this repository's own workflow files on this machine, far enough to
// try what they do: the jobs in their order, their conditions, the values
// that go from step to step and from job to job, and every step's script as
// it stands in the file, in bash. The four actions they use are done here:
// a checkout, a folder handed from job to job, and Node.js, which is there. A
// job that runs another workflow of the repository runs it here too.
//
// Each job has a token with the permissions the file gives it, and may push
// only when it may write contents. It is no copy of GitHub: a queue and a
// time limit are not kept here.

import { spawn, spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { delimiter, dirname, join } from 'node:path';
import yaml from 'js-yaml';
import { repoRoot } from '../lib/tree.mjs';
import { HERE } from './github.mjs';

/** The bash that comes with git on Windows, where "bash" may be another system's; "bash" elsewhere. */
export function findBash() {
  if (process.platform !== 'win32') return 'bash';
  const at = spawnSync('git', ['--exec-path'], { encoding: 'utf8' }).stdout?.trim();
  const own = at && join(at.replace(/[\\/][^\\/]+[\\/]libexec[\\/]git-core$/, ''), 'bin', 'bash.exe');
  return own && existsSync(own) ? own : 'bash';
}
/** Whether this machine has what a workflow's steps need. */
export const canRun = () => spawnSync('git', ['--version'], { stdio: 'ignore' }).status === 0 && spawnSync(findBash(), ['--version'], { stdio: 'ignore' }).status === 0;

/** A program's end: `{ status, out }`. The stand-in for GitHub answers meanwhile. */
export const run = (program, args, { cwd, env } = {}) =>
  new Promise((done) => {
    const child = spawn(program, args, { cwd, env: env ?? process.env });
    let out = '';
    child.stdout.on('data', (chunk) => (out += chunk));
    child.stderr.on('data', (chunk) => (out += chunk));
    child.on('error', (e) => done({ status: 127, out: `${out}${e.message}` }));
    child.on('close', (status) => done({ status, out }));
  });

/** The value of an expression between ${{ and }}: names, texts, ==, !=, &&, ||, ! and the status functions. */
export function evaluate(text, contexts, status) {
  let code = '';
  let rest = text.trim();
  while (rest) {
    const m = /^(?:'((?:[^']|'')*)'|(success|failure|cancelled|always)\(\)|([A-Za-z_][\w-]*(?:\.[\w-]+)+)|(true|false|\d+|\|\||&&|==|!=|!|\(|\)|\s+))/.exec(rest);
    if (!m) throw new Error(`the expression ${text} is not one this runner reads`);
    if (m[1] !== undefined) code += JSON.stringify(m[1].replaceAll("''", "'"));
    else if (m[2]) code += `status.${m[2]}()`;
    else if (m[3]) code += `value(${JSON.stringify(m[3])})`;
    else code += m[4];
    rest = rest.slice(m[0].length);
  }
  const value = (path) => path.split('.').reduce((at, name) => (at === null || at === undefined ? undefined : at[name]), contexts) ?? '';
  return new Function('value', 'status', `return (${code});`)(value, status);
}
const filledIn = (text, contexts, status) => String(text).replace(/\$\{\{(.*?)\}\}/gs, (_, expression) => String(evaluate(expression, contexts, status)));
const outputsOf = (file) => Object.fromEntries((existsSync(file) ? readFileSync(file, 'utf8') : '').split('\n').filter((line) => line.includes('=')).map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]));
const posix = (path) => path.replaceAll('\\', '/');

/**
 * What runs the workflows of the bare repository `origin`, beside the
 * stand-in `github`, with everything it makes under `dir`. The repository has
 * no secret and no variable.
 * `run(file, { event, eventName, inputs })` returns `{ jobs, log }`: each
 * job's `result` (`success`, `failure` or `skipped`), and as `called` what a
 * job ran in place of steps, another workflow's `{ jobs, log }`.
 */
export function openRunner({ origin, github, dir }) {
  const bash = findBash();
  const bin = join(dir, 'bin');
  const home = join(dir, 'home');
  for (const path of [bin, home]) mkdirSync(path, { recursive: true });
  // The programs a step finds first: gh and npm are stand-ins, the packages are this checkout's.
  writeFileSync(join(bin, 'gh'), `#!/bin/sh\nexec node "${posix(join(repoRoot, 'tools', 'local', 'gh.mjs'))}" "$@"\n`, { mode: 0o755 });
  writeFileSync(
    join(bin, 'npm'),
    `#!/bin/sh\n# npm ci, and nothing else: the packages of this checkout.\n[ "$1" = ci ] || { echo "npm: not a call this stand-in knows: $*" >&2; exit 64; }\ninto=.\n[ "$2" = --prefix ] && into=$3\nexec node -e 'const fs = require("node:fs"); if (!fs.existsSync(process.argv[2])) fs.symlinkSync(process.argv[1], process.argv[2], "junction")' "${posix(join(repoRoot, 'node_modules'))}" "$into/node_modules"\n`,
    { mode: 0o755 },
  );
  // The repository's address is the stand-in's; git finds it on the disk, and only a job that may write finds where to push.
  const shared = `[core]\n\tautocrlf = false\n[user]\n\tname = Test\n\temail = test@example.invalid\n[safe]\n\tdirectory = *\n[url "file:///${posix(dirname(dirname(origin))).replace(/^\//, '')}/"]\n\tinsteadOf = ${github.address}/\n`;
  writeFileSync(join(home, 'writes'), shared);
  writeFileSync(join(home, 'reads'), `${shared}[url "file:///this-job-may-not-push/"]\n\tpushInsteadOf = ${github.address}/\n`);
  const plain = { ...process.env, HOME: home, GIT_CONFIG_GLOBAL: join(home, 'reads'), GIT_CONFIG_NOSYSTEM: '1' };
  for (const name of ['GITHUB_TOKEN', 'GH_TOKEN', 'HOMESM_TREE', 'GH_HOST', 'GH_REPO']) delete plain[name];
  const pathName = Object.keys(plain).find((name) => name.toUpperCase() === 'PATH') ?? 'PATH';
  plain[pathName] = `${bin}${delimiter}${plain[pathName]}`;
  const checkouts = new Map();
  let count = 0;

  const git = async (cwd, ...args) => {
    const done = await run('git', args, { cwd, env: plain });
    if (done.status !== 0) throw new Error(`git ${args.join(' ')}: ${done.out}`);
    return done.out.trim();
  };
  const clone = async (ref, to) => {
    await git(dir, 'clone', '--quiet', '--no-checkout', posix(origin), posix(to));
    await git(to, 'fetch', '--quiet', 'origin', ref);
    await git(to, 'checkout', '--quiet', '--detach', 'FETCH_HEAD');
  };
  /** A checkout of the branch main as a job begins with: made once for each commit, and emptied of what the job before left. */
  const mainCheckout = async () => {
    const commit = await git(origin, 'rev-parse', 'refs/heads/main');
    if (!checkouts.has(commit)) {
      const to = join(dir, `main-${commit.slice(0, 10)}`);
      await clone('refs/heads/main', to);
      checkouts.set(commit, to);
    }
    const at = checkouts.get(commit);
    rmSync(join(at, 'node_modules'), { recursive: true, force: true });
    await git(at, 'clean', '-ffdxq');
    const changed = await git(at, 'status', '--porcelain');
    if (changed) throw new Error(`a job changed its checkout: ${changed}`);
    return at;
  };

  const runner = {
    env: plain,
    git,
    close: () => {
      for (const at of checkouts.values()) rmSync(join(at, 'node_modules'), { recursive: true, force: true });
    },
    /** `given`: the permissions of the job that calls this workflow, which none of its jobs may exceed. */
    run: async (file, { event = {}, eventName, inputs = {}, given: most }) => {
      const workflow = yaml.load(await git(origin, 'show', `refs/heads/main:.github/workflows/${file}`));
      const at = join(dir, `run-${++count}`);
      mkdirSync(join(at, 'artifacts'), { recursive: true });
      writeFileSync(join(at, 'event.json'), JSON.stringify(event));
      const jobs = {};
      const log = [];
      for (const [name, job] of Object.entries(workflow.jobs)) {
        const needs = [job.needs ?? []].flat();
        const above = (of) => [of, ...[workflow.jobs[of].needs ?? []].flat().flatMap(above)];
        const failed = needs.flatMap(above).some((n) => jobs[n].result === 'failure');
        const permissions = job.permissions ?? workflow.permissions;
        for (const [what, right] of Object.entries(most ? permissions : {})) if (most[what] !== 'write' && most[what] !== right) throw new Error(`${file}: job ${name} asks for ${what}: ${right}, which the job that calls it may not give`);
        const contexts = {
          github: { ref: 'refs/heads/main', repository: HERE, server_url: github.address, event, token: github.token(permissions), run_id: count },
          needs: Object.fromEntries(needs.map((n) => [n, jobs[n]])),
          inputs,
          steps: {},
          runner: {},
        };
        const status = { success: () => needs.every((n) => jobs[n].result === 'success'), failure: () => failed, cancelled: () => false, always: () => true };
        const condition = String(job.if ?? 'success()').replace(/^\s*\$\{\{(.*)\}\}\s*$/s, '$1');
        jobs[name] = { result: 'skipped', outputs: {}, log: '' };
        if (!((/\b(success|failure|cancelled|always)\(\)/.test(condition) || status.success()) && evaluate(condition, contexts, status))) continue;

        if (job.uses) {
          const called = await runner.run(job.uses.replace('./.github/workflows/', ''), { event, eventName, given: permissions });
          log.push(called.log);
          jobs[name] = { result: Object.values(called.jobs).every((j) => j.result === 'success') ? 'success' : 'failure', outputs: {}, log: called.log, called };
          continue;
        }

        const temp = join(at, name);
        mkdirSync(temp, { recursive: true });
        let workspace = join(temp, 'work');
        mkdirSync(workspace);
        const say = (text) => {
          jobs[name].log += text;
          log.push(text);
        };
        let good = true;
        for (const [i, step] of job.steps.entries()) {
          const inStep = { ...status, success: () => good, failure: () => !good };
          const when = String(step.if ?? 'success()').replace(/^\s*\$\{\{(.*)\}\}\s*$/s, '$1');
          if (!((/\b(success|failure|cancelled|always)\(\)/.test(when) || good) && evaluate(when, contexts, inStep))) continue;
          const given = Object.fromEntries(Object.entries(step.with ?? {}).map(([key, value]) => [key, filledIn(value, contexts, inStep)]));
          const action = step.uses?.split('@')[0];
          try {
            if (action === 'actions/checkout') {
              const ref = given.ref ?? (event.pull_request ? `refs/pull/${event.pull_request.number}/merge` : undefined);
              if ((ref === undefined || ref === 'main') && given.path === undefined) workspace = await mainCheckout();
              else await clone(ref ?? 'refs/heads/main', join(workspace, given.path ?? '.'));
            } else if (action === 'actions/upload-artifact') {
              if (!existsSync(join(workspace, given.path))) throw new Error(`there is no ${given.path} to hand on`);
              // As GitHub does it: files alone are handed on, and no empty folder.
              const handed = join(workspace, given.path);
              const files = (from) => statSync(from).isFile() || readdirSync(from).some((name) => files(join(from, name)));
              cpSync(handed, join(at, 'artifacts', given.name), { recursive: true, filter: files });
            } else if (action === 'actions/download-artifact') {
              if (!existsSync(join(at, 'artifacts', given.name))) throw new Error(`there is no artifact ${given.name}`);
              cpSync(join(at, 'artifacts', given.name), join(workspace, given.path), { recursive: true });
            } else if (action === 'actions/setup-node') continue;
            else if (step.uses) throw new Error(`${step.uses} is no action this runner knows`);
            else {
              if (step.run.includes('${{')) throw new Error('the script holds an expression');
              const script = join(temp, `step-${i}.sh`);
              const outputs = join(temp, `outputs-${i}`);
              writeFileSync(script, step.run);
              writeFileSync(outputs, '');
              const own = Object.fromEntries(Object.entries(step.env ?? {}).map(([key, value]) => [key, filledIn(value, contexts, inStep)]));
              const done = await run(bash, ['--noprofile', '--norc', '-eo', 'pipefail', posix(script)], {
                cwd: workspace,
                env: {
                  ...plain,
                  GIT_CONFIG_GLOBAL: join(home, permissions?.contents === 'write' ? 'writes' : 'reads'),
                  GITHUB_API_URL: github.api,
                  GITHUB_SERVER_URL: github.address,
                  GITHUB_REPOSITORY: HERE,
                  GITHUB_EVENT_NAME: eventName,
                  GITHUB_EVENT_PATH: posix(join(at, 'event.json')),
                  GITHUB_OUTPUT: posix(outputs),
                  GITHUB_STEP_SUMMARY: posix(join(temp, 'summary.md')),
                  RUNNER_TEMP: posix(temp),
                  ...own,
                },
              });
              say(done.out);
              if (step.id) contexts.steps[step.id] = { outputs: outputsOf(outputs) };
              if (done.status !== 0) throw new Error(`exit ${done.status}`);
            }
          } catch (e) {
            good = false;
            say(`${file}: ${name}: ${step.name}: ${e.message}\n`);
          }
        }
        jobs[name].result = good ? 'success' : 'failure';
        jobs[name].outputs = Object.fromEntries(Object.entries(job.outputs ?? {}).map(([key, value]) => [key, filledIn(value, contexts, status)]));
        const summary = join(temp, 'summary.md');
        if (existsSync(summary)) jobs[name].summary = readFileSync(summary, 'utf8');
      }
      return { jobs, log: log.join(''), at };
    },
  };
  return runner;
}
export { posix };
