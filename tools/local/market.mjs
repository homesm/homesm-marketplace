// The whole marketplace on this machine: a stand-in for GitHub
// (tools/local/github.mjs), a repository made from this checkout, and this
// repository's own workflows run against both (tools/local/workflow.mjs).
// People send forms and make releases; maintainers open pull requests, merge,
// block and start workflows. What is published is on the branch `published` of
// the repository, as it would be on GitHub.

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { LABELS } from '../lib/form.mjs';
import { repoRoot } from '../lib/tree.mjs';
import { HERE, openGithub } from './github.mjs';
import { openRunner, posix } from './workflow.mjs';

/** What a checkout of the branch main holds, as far as anything here reads it. */
const PARTS = ['.github', '.gitignore', 'tools', 'contracts', 'items', 'package.json', 'package-lock.json', 'publishers.json', 'apps.json', 'withdrawn.json', 'blocked.json', 'README.md', 'CONTRIBUTING.md', 'REVIEWING.md'];

export const MAINTAINER = { id: 42, login: 'the-owner' };

/** The text of a filled-in form, as GitHub writes it. */
export const shareBody = ({ file, text, licence = true }) =>
  [`### ${LABELS.file}`, '', file, '', `### ${LABELS.text}`, '', '```text', ...text.replace(/\n$/, '').split('\n'), '```', '', `### ${LABELS.licence}`, '', `- [${licence ? 'X' : ' '}] I may share this file.`].join('\r\n');
export const appBody = ({ repository, licence = true }) => [`### ${LABELS.repository}`, '', repository, '', `### ${LABELS.licence}`, '', `- [${licence ? 'X' : ' '}] I may share this app.`].join('\r\n');

/**
 * Opens a marketplace in the new folder `dir`. What each of its functions
 * runs, it returns: the jobs of the workflow, the robot's last answer in the
 * form's thread, and the publishing that followed, when there was one.
 */
export async function openMarket({ dir }) {
  const github = await openGithub();
  const origin = join(dir, 'github', ...HERE.split('/'));
  mkdirSync(origin, { recursive: true });
  const runner = openRunner({ origin, github, dir });
  const { git } = runner;
  await git(origin, 'init', '--quiet', '--bare', '--initial-branch=main');
  const main = join(dir, 'main');
  mkdirSync(main);
  for (const part of PARTS) cpSync(join(repoRoot, part), join(main, part), { recursive: true });
  writeFileSync(join(main, 'publishers.json'), `${JSON.stringify({ homesm: { level: 'official', name: 'HomeSM', url: 'https://home-sm.com', maintainers: [MAINTAINER] } }, null, 2)}\n`);
  await git(main, 'init', '--quiet', '--initial-branch=main');
  await git(main, 'remote', 'add', 'origin', posix(origin));
  github.addUser(MAINTAINER);

  const write = (files) => {
    for (const [place, content] of Object.entries(files)) {
      const path = join(main, ...place.split('/'));
      if (content === null) {
        rmSync(path, { recursive: true, force: true });
        continue;
      }
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, typeof content === 'string' ? content : `${JSON.stringify(content, null, 2)}\n`);
    }
  };
  const commit = async (message) => {
    await git(main, 'add', '--all');
    await git(main, 'commit', '--quiet', '--allow-empty', '-m', message);
    return git(main, 'rev-parse', 'HEAD');
  };
  await commit('The marketplace');
  await git(main, 'push', '--quiet', 'origin', 'main');

  let pulls = 900;
  const results = (ran) => Object.fromEntries(Object.entries(ran.jobs).map(([name, job]) => [name, job.result]));
  const publish = async (eventName = 'workflow_dispatch') => {
    const ran = await runner.run('publish.yml', { eventName });
    return { ...ran, results: results(ran) };
  };
  /** The publishing a run of the robot ended with, or undefined. */
  const published = ({ jobs: { publish: job } }) => job.called && { ...job.called, results: results(job.called) };
  const share = async (action, issue, sender) => {
    const ran = await runner.run('share.yml', { eventName: 'issues', event: { action, issue: github.issueDoc(issue), sender: { id: sender.id, login: sender.login }, repository: { full_name: HERE } } });
    return { ...ran, results: results(ran), issue, answer: issue.comments.at(-1)?.body, answers: issue.comments.length, published: published(ran) };
  };

  return {
    github,
    main,
    origin,
    git,
    /** A maintainer starts the workflow `publish`. */
    publish: () => publish(),
    /** Someone sends a form. `body` is its text (shareBody, appBody). */
    send: (user, title, body) => share('opened', github.addIssue({ title, body, user }), user),
    /** Someone changes the text of a form, its author or another account. */
    edit: (user, issue, body) => {
      Object.assign(issue, { body });
      return share('edited', issue, user);
    },
    /** The robot's six hours are over, or a maintainer starts it with `inputs`. */
    releases: async (inputs) => {
      const ran = await runner.run('releases.yml', inputs ? { eventName: 'workflow_dispatch', inputs } : { eventName: 'schedule' });
      return { ...ran, results: results(ran), published: published(ran) };
    },
    /** A maintainer changes the branch main, which publishes. */
    maintain: async (message, files) => {
      write(files);
      await commit(message);
      await git(main, 'push', '--quiet', 'origin', 'main');
      return publish('push');
    },
    /** Someone opens a pull request with `files`: the check of it, by the workflow. */
    pullRequest: async (user, files) => {
      const base = await git(main, 'rev-parse', 'HEAD');
      write(files);
      const head = await commit(`A pull request of ${user.login}`);
      const number = ++pulls;
      await git(main, 'push', '--quiet', 'origin', `HEAD:refs/pull/${number}/merge`);
      await git(main, 'reset', '--quiet', '--hard', base);
      const ran = await runner.run('check.yml', { eventName: 'pull_request', event: { pull_request: { number, user, base: { sha: base }, head: { sha: head } } } });
      return { head, results: results(ran), jobs: ran.jobs, summary: ran.jobs.submission.summary ?? '', log: ran.log };
    },
    /** A maintainer merges it, which publishes. */
    merge: async ({ head }) => {
      await git(main, 'merge', '--quiet', '--ff-only', head);
      await git(main, 'push', '--quiet', 'origin', 'main');
      return publish('push');
    },
    /** What a branch of data holds now, in the new folder `to`. */
    branch: async (name, to) => {
      await git(dir, 'clone', '--quiet', '--single-branch', '--branch', name, posix(origin), posix(to));
      rmSync(join(to, '.git'), { recursive: true, force: true });
      return to;
    },
    /** One file of a branch, as text, or null. */
    file: async (name, place) => git(origin, 'show', `refs/heads/${name}:${place}`).catch(() => null),
    commits: async (name) => Number(await git(origin, 'rev-list', '--count', `refs/heads/${name}`)),
    close: async () => {
      runner.close();
      await github.close();
    },
  };
}
export const readJson = (path) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null);
