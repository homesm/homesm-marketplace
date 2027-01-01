#!/usr/bin/env node
// Makes a whole marketplace on this machine and tries it: a stand-in for
// GitHub, this checkout as its repository, and this repository's own
// workflows run against both (tools/local/). People share a recipe, a device
// description, a card, a page and an app, and a new version of each, and a
// maintainer changes one of the project's own items; a refused one, a
// stranger's, an app with a new owner, a replaced file and a harmful app
// follow (tools/local/story.mjs).
//
//   node tools/local-marketplace.mjs --out <folder> [--app <folder>]
//
//   --out      a folder that does not exist yet, for all it leaves:
//                story.md    what happened, with every answer of the robot
//                published/  the branch published: catalogue.json, items/,
//                            record.json
//                community/  the branch community: items/, authors/, apps/
//                github/     the files of the apps' releases by their path on github.com:
//                            <owner>/<repository>/releases/download/v<version>/
//   --app      a built app of the repository octo-cat/desk-plug: a folder
//              with homesm-app.json and homesm-app.tar, such as out/dist of
//              homesm-module-template. Without it the app is the smallest
//              program there is, which a home can install and not use.
//
// The main project's tools/marketplace-run/run.sh runs HomeSM itself against
// the same stand-in (tools/local/market.mjs).
//
// It needs git, bash and the packages of the lock file, and asks nothing
// outside this machine. Exits 0 when everything came out as it should, 1 when
// something did not, 2 when it was called wrongly.

import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { loadContracts } from './lib/contracts.mjs';
import { checkSite } from './lib/site-check.mjs';
import { builtApp } from './local/app.mjs';
import { openMarket } from './local/market.mjs';
import { tell } from './local/story.mjs';
import { canRun } from './local/workflow.mjs';

const usage = 'usage: node tools/local-marketplace.mjs --out <folder> [--app <folder>]';
const wrongly = (message) => {
  console.error(`${message}\n${usage}`);
  process.exit(2);
};
let values;
try {
  ({ values } = parseArgs({ options: { out: { type: 'string' }, app: { type: 'string' } }, strict: true }));
} catch (e) {
  wrongly(e.message);
}
if (!values.out || existsSync(values.out)) wrongly('--out is needed: a folder that does not exist yet');
if (!canRun()) wrongly('git and bash are needed');
let app;
try {
  app = values.app === undefined ? undefined : builtApp(resolve(values.app));
  if (app && app.manifest.id !== 'octo-cat.desk_plug') throw new Error(`--app: the app's id is ${app.manifest.id}; the story is told with octo-cat.desk_plug`);
} catch (e) {
  wrongly(e.message);
}

const out = resolve(values.out);
const write = (place, content) => {
  const path = join(out, ...place.split('/'));
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, content);
  return path;
};
const dir = mkdtempSync(join(tmpdir(), 'homesm-local-'));
const market = await openMarket({ dir });
const steps = ['# A marketplace on this machine'];
const began = Date.now();
try {
  await tell(market, {
    app,
    say: (title, text) => {
      console.log(`${String(Math.round((Date.now() - began) / 1000)).padStart(4)} s  ${title}`);
      steps.push(`## ${title}`, text.replaceAll('<!-- homesm-robot -->\n', ''));
    },
  });

  mkdirSync(out, { recursive: true });
  write('story.md', `${steps.join('\n\n')}\n`);
  await market.branch('published', join(out, 'published'));
  await market.branch('community', join(out, 'community'));
  for (const repository of market.github.repositories.values()) {
    for (const { tag, files } of repository.releases) {
      for (const [name, bytes] of Object.entries(files)) {
        write(`github/${repository.name.toLowerCase()}/releases/download/${tag}/${name}`, bytes);
      }
    }
  }

  const checked = checkSite({ contracts: loadContracts(), site: join(out, 'published') });
  if (checked.problems.length) throw new Error(checked.problems.join('\n'));
  console.log(`Everything came out as it should. ${relative(process.cwd(), out) || out}: ${checked.items} data item(s) and ${checked.apps} app(s)`);
} catch (e) {
  console.error(e);
  process.exitCode = 1;
} finally {
  await market.close();
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
}
