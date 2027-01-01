// A stand-in for GitHub, on this machine: accounts, repositories with their
// releases, issues with their threads, and the questions this repository's
// tools and workflows ask, answered as GitHub's API and its web address
// answer them. The tests and tools/local-marketplace.mjs use it.
//
// Every request to change something needs a token whose job may do it, as a
// workflow's own token does. What nobody here asks is answered with 404.
//
// Node's built-ins only.

import { createServer } from 'node:http';

export const HERE = 'homesm/homesm-marketplace';

export async function openGithub() {
  const users = new Map();
  const repositories = new Map();
  const issues = new Map();
  const tokens = new Map();
  const asked = [];
  let count = 100;

  const byName = (name) => [...repositories.values()].find((r) => r.name.toLowerCase() === name.toLowerCase()) ?? [...repositories.values()].find((r) => r.before.some((b) => b.toLowerCase() === name.toLowerCase()));
  const userDoc = (user) => ({ id: user.id, login: user.login, type: user.type });
  const repositoryDoc = (r) => ({ id: r.id, name: r.name.split('/')[1], full_name: r.name, private: r.private, owner: userDoc(users.get(r.owner)) });
  const issueDoc = (issue) => ({ number: issue.number, title: issue.title, body: issue.body, state: issue.state, created_at: issue.created_at, user: userDoc(issue.user) });

  /** The API: `{ status, doc }` for a question. */
  const api = (method, path, query, body, rights) => {
    const mayWrite = (what) => rights?.[what] === 'write';
    let m;
    if (method === 'GET') {
      if ((m = /^\/user\/(\d+)$/.exec(path))) return users.has(Number(m[1])) ? { status: 200, doc: userDoc(users.get(Number(m[1]))) } : { status: 404 };
      if ((m = /^\/repositories\/(\d+)$/.exec(path))) return repositories.get(Number(m[1])) ? { status: 200, doc: repositoryDoc(repositories.get(Number(m[1]))) } : { status: 404 };
      if ((m = /^\/repos\/([^/]+\/[^/]+)\/issues$/.exec(path)) && m[1] === HERE) {
        const creator = query.get('creator')?.toLowerCase();
        return { status: 200, doc: [...issues.values()].filter((i) => i.user.login.toLowerCase() === creator).toReversed().slice(0, 100).map(issueDoc) };
      }
      if ((m = /^\/repos\/([^/]+\/[^/]+)\/issues\/(\d+)\/comments$/.exec(path)) && m[1] === HERE) return { status: 200, doc: (issues.get(Number(m[2]))?.comments ?? []).map((c) => ({ id: c.id, body: c.body, user: { login: c.login } })) };
      if ((m = /^\/repos\/([^/]+\/[^/]+)$/.exec(path))) {
        const found = byName(m[1]);
        return found && !found.private ? { status: 200, doc: repositoryDoc(found) } : { status: 404 };
      }
    }
    if ((m = /^\/repos\/([^/]+\/[^/]+)\/issues\/(\d+)\/comments$/.exec(path)) && method === 'POST' && issues.has(Number(m[2]))) {
      if (!mayWrite('issues')) return { status: 403 };
      issues.get(Number(m[2])).comments.push({ id: ++count, login: 'github-actions[bot]', body: body.body });
      return { status: 201, doc: { id: count } };
    }
    if ((m = /^\/repos\/([^/]+\/[^/]+)\/issues\/comments\/(\d+)$/.exec(path)) && method === 'PATCH') {
      if (!mayWrite('issues')) return { status: 403 };
      const comment = [...issues.values()].flatMap((i) => i.comments).find((c) => c.id === Number(m[2]));
      if (!comment) return { status: 404 };
      comment.body = body.body;
      return { status: 200, doc: { id: comment.id } };
    }
    if ((m = /^\/repos\/([^/]+\/[^/]+)\/issues\/(\d+)$/.exec(path)) && method === 'PATCH' && issues.has(Number(m[2]))) {
      if (!mayWrite('issues')) return { status: 403 };
      issues.get(Number(m[2])).state = body.state;
      return { status: 200, doc: {} };
    }
    return { status: 404 };
  };

  /** The web address: a release's file, by way of the two redirects GitHub answers with. */
  const web = (path) => {
    let m;
    if ((m = /^\/([^/]+\/[^/]+)\/releases\/latest\/download\/([^/]+)$/.exec(path))) {
      const r = byName(m[1]);
      const newest = r && !r.private ? r.releases.at(-1) : undefined;
      return newest ? { status: 302, to: `/${r.name}/releases/download/${newest.tag}/${m[2]}` } : { status: 404 };
    }
    if ((m = /^\/([^/]+\/[^/]+)\/releases\/download\/([^/]+)\/([^/]+)$/.exec(path))) {
      const r = byName(m[1]);
      return r && !r.private && r.releases.find((x) => x.tag === m[2])?.files[m[3]] ? { status: 302, to: `/stored/${r.id}/${m[2]}/${m[3]}` } : { status: 404 };
    }
    if ((m = /^\/stored\/(\d+)\/([^/]+)\/([^/]+)$/.exec(path))) {
      const bytes = repositories.get(Number(m[1]))?.releases.find((x) => x.tag === m[2])?.files[m[3]];
      return bytes ? { status: 200, bytes } : { status: 404 };
    }
    return { status: 404 };
  };

  const server = createServer((request, response) => {
    const url = new URL(request.url, 'http://here');
    const chunks = [];
    request.on('data', (chunk) => chunks.push(chunk));
    request.on('end', () => {
      if (!url.pathname.startsWith('/api/')) {
        const { status, to, bytes } = web(decodeURIComponent(url.pathname));
        response.writeHead(status, to ? { location: to } : { 'content-type': 'application/octet-stream' });
        return response.end(bytes);
      }
      const path = decodeURIComponent(url.pathname.slice(4));
      asked.push(`${request.method} ${path}`);
      if (here.down && request.method === 'GET' && !path.endsWith('/comments')) {
        response.writeHead(503);
        return response.end();
      }
      const token = /^(?:Bearer|token) (.+)$/.exec(request.headers.authorization ?? '')?.[1];
      const { status, doc } = api(request.method, path, url.searchParams, chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : undefined, tokens.get(token));
      response.writeHead(status, { 'content-type': 'application/json' });
      return response.end(JSON.stringify(doc ?? { message: 'Not Found' }));
    });
  });
  await new Promise((done) => server.listen(0, '127.0.0.1', done));
  const address = `http://127.0.0.1:${server.address().port}`;

  const here = {
    address,
    /** While it is true, the API answers no question with anything but an error of its own. */
    down: false,
    api: `${address}/api`,
    issues,
    asked,
    users,
    repositories,
    /** A job's own token, with the job's permissions. */
    token: (permissions) => {
      const token = `token-of-job-${++count}`;
      tokens.set(token, permissions);
      return token;
    },
    addUser: (user) => users.set(user.id, { type: 'User', ...user }),
    addRepository: (name, owner) => {
      const repository = { id: 7_000_000 + ++count, name, owner: owner.id, private: false, releases: [], before: [] };
      repositories.set(repository.id, repository);
      return repository;
    },
    addIssue: ({ title, body, user }) => {
      const number = ++count;
      const issue = { number, title, body, user: users.get(user.id), state: 'open', created_at: new Date().toISOString(), comments: [] };
      issues.set(number, issue);
      return issue;
    },
    issueDoc,
    close: () => new Promise((done) => server.close(done)),
  };
  return here;
}
