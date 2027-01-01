#!/usr/bin/env node
// The robot's two tasks (lib/robot.mjs), as the workflows run them:
//
//   node tools/robot.mjs form --event <file> --out <folder> [--community <folder>] [--now <seconds>] [--github-output <file>]
//   node tools/robot.mjs releases --out <folder> [--community <folder>] [--resume <id>] [--remove <id>]
//        [--now <seconds>] [--github-output <file>]
//
//   form          reads the form of an `issues` event (--event, the file
//                 GitHub names in GITHUB_EVENT_PATH).
//   releases      looks at every linked app and at the project's own
//                 (apps.json) for a new release, and at every author for the
//                 login they have now.
//   --community   the content of the branch community; left out while that
//                 branch does not exist.
//   --resume      an app whose updates a maintainer lets go on, after the
//                 numbers of its repository changed.
//   --remove      an item or an app a maintainer takes out.
//   --out         a new folder for what is to be done:
//                   files/<place>        what the branch community is to hold
//                   remove               item folders it is to lose, one a line
//                   answers/<number>.md  the answer in that form's thread
//                   edit                 forms whose last answer this one replaces
//                   close                forms that are done
//   --github-output  writes `result`, `act` (whether there is anything to do)
//                 and `changed` (whether the branch changes) to this file.
//
// It decides and writes nothing outside --out. Who GitHub is comes from
// GITHUB_API_URL, GITHUB_SERVER_URL and GITHUB_REPOSITORY, as a workflow has
// them; GITHUB_TOKEN only reads.
//
// Exits 0 when it decided, a refusal included, 1 when it could not (GitHub
// did not answer, the main branch's lists do not read, or --resume or
// --remove names nothing they can be done to), 2 when it was called wrongly.

import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { COMMUNITY_PLACE, readCommunity } from './lib/community.mjs';
import { loadContracts, repoRoot } from './lib/contracts.mjs';
import { github } from './lib/github.mjs';
import { parseJson } from './lib/json.mjs';
import { ITEM, readBlocked, readOwnApps } from './lib/repo.mjs';
import { handleForm, handleReleases } from './lib/robot.mjs';

const usage = `usage: node tools/robot.mjs form --event <file> --out <folder> [--community <folder>]
       node tools/robot.mjs releases --out <folder> [--community <folder>] [--resume <id>] [--remove <id>]
       both: [--now <seconds>] [--github-output <file>]`;
const wrongly = (message) => {
  console.error(`${message}\n${usage}`);
  process.exit(2);
};
let values;
let task;
try {
  const parsed = parseArgs({
    options: { event: { type: 'string' }, out: { type: 'string' }, community: { type: 'string' }, resume: { type: 'string' }, remove: { type: 'string' }, now: { type: 'string' }, 'github-output': { type: 'string' } },
    allowPositionals: true,
    strict: true,
  });
  ({ values } = parsed);
  [task] = parsed.positionals;
  if (parsed.positionals.length !== 1 || !['form', 'releases'].includes(task)) throw new Error('the task is form or releases');
} catch (e) {
  wrongly(e.message);
}
if (!values.out || existsSync(values.out)) wrongly('--out is needed: a folder that does not exist yet');
if ((task === 'form') !== (values.event !== undefined)) wrongly('--event is needed for a form, and for nothing else');
if (values.community !== undefined && !existsSync(values.community)) wrongly(`--community: ${values.community} is not a folder`);
for (const name of ['resume', 'remove']) if (values[name] !== undefined && (task !== 'releases' || !ITEM.test(values[name]))) wrongly(`--${name} takes the id of an item, with releases`);
if (values.now !== undefined && !/^\d{1,15}$/.test(values.now)) wrongly('--now must be a whole number of seconds since 1970');

const repository = process.env.GITHUB_REPOSITORY ?? 'homesm/homesm-marketplace';
const now = values.now === undefined ? Math.floor(Date.now() / 1000) : Number(values.now);
let done;
try {
  const { blocked, problems } = readBlocked(repoRoot);
  if (problems.length) throw new Error(`blocked.json: ${problems.join('; ')}`);
  const own = readOwnApps(repoRoot);
  if (own.problems.length) throw new Error(`apps.json: ${own.problems.join('; ')}`);
  const community = readCommunity(values.community === undefined ? undefined : resolve(values.community));
  for (const p of community.problems) console.log(`The branch community: ${p}`);
  const context = { community, blocked, contracts: loadContracts(), github: github(), now };
  done =
    task === 'form'
      ? await handleForm({ ...context, event: parseJson(readFileSync(values.event)), root: repoRoot, repository })
      : await handleReleases({ ...context, ownApps: own.ownApps, resume: values.resume, remove: values.remove });
} catch (e) {
  console.error(`Nothing was decided: ${e.message}`);
  process.exit(1);
}

// On one line each: a line can quote what an author wrote.
for (const line of done.log) console.log(String(line).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]/g, ' '));
if (done.result === 'failed') process.exit(1);

const out = resolve(values.out);
mkdirSync(join(out, 'answers'), { recursive: true });
for (const [place, bytes] of done.files) {
  if (!COMMUNITY_PLACE.test(place)) throw new Error(`${place} is not a place of the branch community`);
  const file = join(out, 'files', ...place.split('/'));
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, bytes);
}
for (const [number, text] of done.answers) writeFileSync(join(out, 'answers', `${number}.md`), text);
const list = (name, entries) => writeFileSync(join(out, name), entries.map((entry) => `${entry}\n`).join(''));
list('remove', done.remove);
list('close', done.close);
list('edit', task === 'form' ? [...done.answers.keys()].filter((number) => !done.close.includes(number)) : []);

const changed = done.files.size > 0 || done.remove.length > 0;
const act = changed || done.answers.size > 0;
if (values['github-output'] !== undefined) appendFileSync(values['github-output'], `result=${done.result}\nact=${act}\nchanged=${changed}\n`);
console.log(`Robot: ${task}: ${done.result}; ${done.files.size} file(s) for the branch community, ${done.answers.size} answer(s)`);
