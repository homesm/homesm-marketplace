// A stand-in for GitHub's command line, for the calls this repository's
// scripts and workflows make and no others: it asks the stand-in for GitHub
// at GITHUB_API_URL (tools/local/github.mjs) with the job's own token. A call
// it does not know ends with 64, so that no test passes over one.
//
// Node's built-ins only.

import { readFileSync } from 'node:fs';

const args = process.argv.slice(2);
const unknown = () => {
  console.error(`gh: not a call this stand-in knows: ${args.join(' ')}`);
  process.exit(64);
};
const ask = async (method, path, body) => {
  const response = await fetch(`${process.env.GITHUB_API_URL}/${path}`, { method, headers: { authorization: `Bearer ${process.env.GH_TOKEN ?? ''}` }, body: body && JSON.stringify(body) });
  if (!response.ok) {
    console.error(`gh: HTTP ${response.status} (${method} ${path})`);
    process.exit(1);
  }
  return response.json();
};
/** The robot's own answers in a thread: what tools/answer.sh asks for with this expression. */
const ROBOTS = '.[] | select(.user.login == "github-actions[bot]" and (.body | startswith("<!-- homesm-robot -->"))) | .id';

if (args[0] === 'api') {
  let method = 'GET';
  let path;
  let jq;
  const body = {};
  for (let i = 1; i < args.length; i++) {
    if (args[i] === '--method') method = args[++i];
    else if (args[i] === '--jq') jq = args[++i];
    else if (args[i] === '-f' || args[i] === '-F') {
      const [, name, value] = /^([^=]+)=([^]*)$/.exec(args[++i]);
      body[name] = args[i - 1] === '-F' && value.startsWith('@') ? readFileSync(value.slice(1), 'utf8') : value;
    } else if (args[i] === '--silent' || args[i] === '--paginate') continue;
    else if (path === undefined && !args[i].startsWith('-')) path = args[i];
    else unknown();
  }
  const answer = await ask(method, path, Object.keys(body).length ? body : undefined);
  if (jq === ROBOTS) for (const c of answer) if (c.user.login === 'github-actions[bot]' && c.body.startsWith('<!-- homesm-robot -->')) console.log(c.id);
  if (jq !== undefined && jq !== ROBOTS) unknown();
} else unknown();
