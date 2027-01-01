// Asking GitHub: its API, and the files of a release. Every answer is read
// as data, with a limit on its size and its time.
//
// The addresses are GITHUB_API_URL and GITHUB_SERVER_URL, which a workflow
// sets, so that a test can put a server of its own in GitHub's place. The
// token goes to the API and nowhere else; a file is fetched without it, as a
// home fetches it.
//
// Node's built-ins only.

const TIMEOUT_MS = 30_000;
const TRIES = 3;
const REDIRECTS_MOST = 5;
const API_MAX_BYTES = 8 * 1024 * 1024;

/** GitHub could not be asked: nobody's mistake, and nothing is decided by it. */
export class Unreachable extends Error {}

const wait = (ms) => new Promise((done) => setTimeout(done, ms));

/** Reads a response's body, or null when it is longer than `most` bytes. */
async function readBody(response, most) {
  if (Number(response.headers.get('content-length')) > most) {
    await response.body?.cancel();
    return null;
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body ?? []) {
    size += chunk.length;
    if (size > most) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}

/**
 * A client: `api(path)` asks the API and returns `{ status, doc }`;
 * `download(path, most)` fetches a file of the web address and returns
 * `{ status, bytes }`, with `bytes` null when it is longer than `most`. Both
 * throw Unreachable when there is no answer. `asked()` says how many
 * questions the API was asked.
 */
export function github({ api = process.env.GITHUB_API_URL || 'https://api.github.com', web = process.env.GITHUB_SERVER_URL || 'https://github.com', token = process.env.GITHUB_TOKEN, pause = 1000 } = {}) {
  let count = 0;
  const { host } = new URL(web);
  // GitHub sends a release's file from hosts of its own.
  const mayServe = (url) => url.protocol === new URL(web).protocol && (url.host === host || (host === 'github.com' && url.hostname.endsWith('.githubusercontent.com') && url.port === ''));

  /** One request, tried again when GitHub answers with an error of its own. */
  const ask = async (url, headers, redirect, most) => {
    let last;
    for (let turn = 1; turn <= TRIES; turn++) {
      try {
        const response = await fetch(url, { headers: { 'user-agent': 'homesm-marketplace', ...headers }, redirect, signal: AbortSignal.timeout(TIMEOUT_MS) });
        if (response.status < 500 && response.status !== 429) return { response, body: await readBody(response, most) };
        last = `answered ${response.status}`;
        await response.body?.cancel();
      } catch (e) {
        last = e.cause?.code ?? e.name;
      }
      if (turn < TRIES) await wait(turn * pause);
    }
    throw new Unreachable(`${new URL(url).host} could not be asked: ${last}`);
  };

  return {
    asked: () => count,
    api: async (path) => {
      count += 1;
      const { response, body } = await ask(`${api}${path}`, { accept: 'application/vnd.github+json', ...(token ? { authorization: `Bearer ${token}` } : {}) }, 'follow', API_MAX_BYTES);
      // Not allowed, or too many questions this hour: no answer about the thing asked.
      if ([401, 403].includes(response.status)) throw new Unreachable(`GitHub's API did not answer (${response.status})`);
      let doc = null;
      try {
        doc = body === null || body.length === 0 ? null : JSON.parse(body.toString('utf8'));
      } catch {
        throw new Unreachable("GitHub's API gave an answer that is not JSON");
      }
      return { status: response.status, doc };
    },
    download: async (path, most) => {
      let url = new URL(path, web);
      for (let hop = 0; hop <= REDIRECTS_MOST; hop++) {
        if (!mayServe(url)) return { status: 404, bytes: null };
        const { response, body } = await ask(url.href, {}, 'manual', most);
        const to = response.headers.get('location');
        if (response.status >= 300 && response.status < 400 && to) {
          url = new URL(to, url);
          continue;
        }
        return { status: response.status, bytes: body };
      }
      return { status: 404, bytes: null };
    },
  };
}
