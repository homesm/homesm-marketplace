// The whole marketplace, from a form to the published branch: this
// repository's own workflows, run against a stand-in for GitHub on this
// machine (tools/local/). What happens, and what has to come of it, is
// tools/local/story.mjs.
//
// GitHub itself is not here. What its runner does with a workflow file (the
// order of the jobs, their conditions, the values between them, a job's own
// rights) is tools/local/workflow.mjs, as far as these files use it.

import assert from 'node:assert/strict';
import { join } from 'node:path';
import { test } from 'node:test';
import { repoRoot } from '../lib/tree.mjs';
import { openMarket } from '../local/market.mjs';
import { tell } from '../local/story.mjs';
import { canRun, evaluate, findBash, posix, run } from '../local/workflow.mjs';
import { folder, write } from './market.mjs';

const skip = canRun() ? false : 'git and bash are needed';

test('from a form to the published branch, and everything that must not pass', { skip }, async () => {
  const market = await openMarket({ dir: folder('market') });
  try {
    const told = [];
    const { catalogue, items } = await tell(market, { say: (title) => told.push(title) });
    assert.equal(told.length, 21);
    assert.ok(items['octo-cat.desk_plug'] && items['octo-cat.hall_light'] && catalogue.withdrawn.length === 0);
    // The branch main has what people merged, and nothing the robot wrote.
    assert.equal(await market.commits('main'), 3);
  } finally {
    await market.close();
  }
});

test('a folder built from a record that is no longer the last one is not published', { skip }, async () => {
  const [remote, built] = [folder('remote'), folder('built')];
  const env = { ...process.env, GIT_CONFIG_GLOBAL: join(folder('home'), 'none'), GIT_CONFIG_NOSYSTEM: '1' };
  const git = async (...args) => (await run('git', ['-C', remote, ...args], { env })).out.trim();
  const publish = (record, from) => {
    write(built, { 'catalogue.json': '{}', 'record.json': record, 'items/a.b/1.0.0/a.b-1.0.0.tar': record });
    return run(findBash(), [posix(join(repoRoot, 'tools', 'publish-branch.sh')), posix(built), posix(remote), ...(from === undefined ? [] : [from])], { env });
  };
  await git('init', '--quiet', '--bare');
  const last = () => git('rev-parse', 'refs/heads/published');
  // There is no such branch yet: it is made, and the next publishing follows the commit it was built from.
  assert.equal((await publish('first')).status, 0);
  const first = await last();
  assert.equal((await publish('second', first)).status, 0);
  const second = await last();
  assert.equal(await git('rev-parse', `${second}^`), first);
  // Built from the first one, or from none, while the second is out: refused, and the branch stays.
  for (const from of [first, undefined, '']) {
    const late = await publish('late', from);
    assert.equal(late.status, 1, late.out);
    assert.match(late.out, /the branch published was not written/);
    assert.equal(await last(), second);
  }
  assert.equal(await git('show', `${second}:record.json`), 'second');
});

test('the runner reads an expression as GitHub does', () => {
  const contexts = { github: { ref: 'refs/heads/main', event: {} }, needs: { look: { result: 'success', outputs: { changed: 'true' } } }, inputs: { resume: true } };
  const status = { success: () => true, failure: () => false, cancelled: () => false, always: () => true };
  const value = (text) => evaluate(text, contexts, status);
  assert.equal(value("github.ref == 'refs/heads/main' && !failure() && (needs.look.outputs.changed == 'true' || needs.look.result == 'failure')"), true);
  assert.deepEqual([value('github.event.issue.number'), value('inputs.resume'), value("'it''s'")], ['', true, "it's"]);
  assert.throws(() => value('process.exit(1)'));
});
