// An app's release in its author's own repository, checked as data (HomeSM's
// docs/contracts/apps.md; docs/contracts/marketplace.md, "An item's file"):
// what homesm-app.json says, the file homesm-app.tar it names, and that each
// program inside is one for the machine it is listed for. Nothing of it is run.
//
// Every refusal is a sentence its author can act on, with a code before it.

import { isDeepStrictEqual } from 'node:util';
import { itemPathProblem, itemPathsProblems, readArchive, sha256 } from './archive.mjs';
import { parseJson } from './json.mjs';
import { communityTextProblems, reservedWord } from './names.mjs';
import {
  APP_FILE,
  APP_FILE_MAX_BYTES,
  APP_MANIFEST_MAX_BYTES,
  APP_PROTOCOL,
  APP_RELEASE_FILE,
  APP_RELEASE_MAX_BYTES,
  ITEM_FILES_MOST,
  ITEM_MANIFEST_MAX_BYTES,
  OFFICIAL_PREFIX,
} from './policy.mjs';
import { latestReleasePath, releaseAddress } from './layout.mjs';
import { VERSION } from './repo.mjs';

/**
 * The repository an author typed, as `{ owner, name }`, or null: an address
 * `https://github.com/<owner>/<name>`, also without its scheme, with `.git`
 * or `/` at its end, or as `<owner>/<name>`.
 */
export function repositoryOf(text) {
  const m = /^(?:https?:\/\/)?(?:(?:www\.)?github\.com\/)?([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})\/([A-Za-z0-9._-]{1,100}?)(?:\.git)?\/?$/.exec(text.trim());
  return m && !['.', '..'].includes(m[2]) ? { owner: m[1], name: m[2] } : null;
}

/**
 * Compares two versions as semantic versioning orders them: below 0 when `a`
 * comes before `b`.
 */
export function compareVersions(a, b) {
  const split = (v) => {
    const [, core, , pre] = /^(\d+\.\d+\.\d+)(-(.+))?$/.exec(v);
    return { core: core.split('.').map(BigInt), pre: pre === undefined ? null : pre.split('.') };
  };
  const sign = (x, y) => (x < y ? -1 : x > y ? 1 : 0);
  const [x, y] = [split(a), split(b)];
  for (let i = 0; i < 3; i++) if (x.core[i] !== y.core[i]) return sign(x.core[i], y.core[i]);
  if (!x.pre || !y.pre) return x.pre ? -1 : y.pre ? 1 : 0;
  for (let i = 0; i < Math.max(x.pre.length, y.pre.length); i++) {
    const [p, q] = [x.pre[i], y.pre[i]];
    if (p === undefined || q === undefined) return p === undefined ? -1 : 1;
    if (p === q) continue;
    const [m, n] = [/^\d+$/.test(p), /^\d+$/.test(q)];
    if (m && n && BigInt(p) !== BigInt(q)) return sign(BigInt(p), BigInt(q));
    if (m !== n) return m ? -1 : 1;
    if (!m) return sign(p, q);
  }
  return 0;
}

/** The machines an app is made for: the `target` of a program file, its path's
 *  ending, and the number of the processor in the head of its ELF file. */
const MACHINES = {
  'riscv64-linux-musl': { ending: 'riscv64', elf: 243 },
  'x86_64-linux-musl': { ending: 'x86_64', elf: 62 },
  'aarch64-linux-musl': { ending: 'aarch64', elf: 183 },
};

/** Whether `bytes` begin as a Linux program for the processor `elf` does: a 64-bit, little-endian ELF file. */
const isProgramFor = (bytes, elf) => bytes.length >= 64 && bytes.subarray(0, 6).toString('latin1') === '\x7fELF\x02\x01' && bytes.readUInt16LE(18) === elf;

/** What is wrong with the programs a manifest lists. */
function programsProblems({ module, files }) {
  const { program } = module.runs;
  const programs = files.filter((file) => file.target !== undefined);
  const problems = [];
  if (!programs.length) problems.push(`[program] the manifest lists no file with a "target": ${program} is built for at least one of ${Object.keys(MACHINES).join(', ')}`);
  for (const { path, target } of programs) {
    if (!Object.hasOwn(MACHINES, target)) problems.push(`[program] ${path} is for ${target}; an app is made for ${Object.keys(MACHINES).join(', ')}`);
    else if (path !== `${program}.${MACHINES[target].ending}`) problems.push(`[program] ${path} is for ${target}; that file is named ${program}.${MACHINES[target].ending}`);
  }
  if (new Set(programs.map((file) => file.target)).size !== programs.length) problems.push('[program] the manifest lists two programs for one machine');
  return problems;
}

/** What is wrong with the manifest of an app, for the item `id` or a new one of the account `owner`. */
export function appManifestProblems(manifest, { contracts, owner, id }) {
  const shape = contracts.manifest(manifest);
  if (shape.length) return shape.map((p) => `[manifest] the manifest is not correct: ${p}`);
  if (manifest.item !== 'module' || !('program' in manifest.module.runs)) return ['[not_an_app] the manifest is not an app\'s: "item" is "module", and "runs" names its "program"'];
  const problems = [];
  const prefix = manifest.id.split('.')[0];
  if (id !== undefined && manifest.id !== id) problems.push(`[id_changed] the release's id is ${manifest.id}; this app is ${id} in the Marketplace, and an id stays, also after its owner took another name`);
  if (id === undefined && prefix !== owner) problems.push(`[id_owner] the app's id is ${manifest.id}; its first half is the repository's owner: ${owner}.${manifest.id.split('.')[1]}`);
  if (manifest.publisher.id !== prefix) problems.push(`[manifest] the manifest's publisher is ${manifest.publisher.id}; it is the first half of the id, ${prefix}`);
  // An id of the project's own passes the first two checks in its own repositories only.
  if (prefix !== OFFICIAL_PREFIX) {
    const word = reservedWord(prefix);
    if (word) problems.push(`[login_reserved] the id's first half holds "${word}", which no community item's id does`);
    problems.push(...communityTextProblems('the name', manifest.name));
    if (manifest.summary !== undefined) problems.push(...communityTextProblems('the summary', manifest.summary));
  }
  if (manifest.replaces !== undefined) problems.push('[replaces] the manifest says it takes over from another item; that is agreed with a maintainer first, in this thread');
  const { module, files } = manifest;
  if (!module.protocol.includes(APP_PROTOCOL)) problems.push(`[protocol] the manifest's protocol does not name version ${APP_PROTOCOL} of the module protocol`);
  if (files.length > ITEM_FILES_MOST) problems.push(`[too_large] the manifest lists ${files.length} files; an app holds at most ${ITEM_FILES_MOST}`);
  for (const file of files) if (itemPathProblem(file.path)) problems.push(`[file_name] the file name ${JSON.stringify(file.path)} ${itemPathProblem(file.path)}`);
  problems.push(...itemPathsProblems(files.map((file) => file.path)).map((p) => `[file_name] ${p}`));
  const size = Buffer.byteLength(JSON.stringify(manifest));
  if (size > APP_MANIFEST_MAX_BYTES) problems.push(`[too_large] the manifest is ${size} bytes; the Marketplace's list takes at most ${APP_MANIFEST_MAX_BYTES}`);
  for (const capability of module.offers ?? []) if (!contracts.capabilities.has(capability)) problems.push(`[offers] the manifest offers ${JSON.stringify(capability)}, which is no capability HomeSM knows`);
  return [...problems, ...programsProblems(manifest)];
}

/** What is wrong with an app's file, whose manifest `manifest` passed. */
export function appFileProblems(bytes, manifest) {
  const { entries, problem } = readArchive(bytes, { asAHome: true });
  if (problem) return [`[file] ${APP_FILE} ${problem}`];
  const held = new Map();
  for (const { name, data } of entries) {
    if (held.has(name)) return [`[file] ${APP_FILE} holds ${JSON.stringify(name)} twice`];
    held.set(name, data);
  }
  const inside = held.get('manifest.json');
  if (!inside) return [`[file] ${APP_FILE} holds no manifest.json`];
  if (inside.length > ITEM_MANIFEST_MAX_BYTES) return [`[file] the manifest.json inside ${APP_FILE} is larger than ${ITEM_MANIFEST_MAX_BYTES} bytes`];
  let doc;
  try {
    doc = parseJson(inside);
  } catch {
    return [`[file] the manifest.json inside ${APP_FILE} is not JSON`];
  }
  if (!isDeepStrictEqual(doc, manifest)) return [`[file] the manifest inside ${APP_FILE} is not the one in ${APP_RELEASE_FILE}`];
  const problems = [];
  for (const file of manifest.files) {
    const data = held.get(file.path);
    if (!data) problems.push(`[file] ${APP_FILE} does not hold ${file.path}, which the manifest lists`);
    else if (sha256(data) !== file.sha256) problems.push(`[file] ${file.path} is not the file the manifest names: its SHA-256 is another`);
  }
  for (const name of held.keys()) if (name !== 'manifest.json' && !manifest.files.some((file) => file.path === name)) problems.push(`[file] ${APP_FILE} holds ${JSON.stringify(name)}, which the manifest does not list`);
  if (problems.length) return problems;
  return manifest.files
    .filter((file) => file.target !== undefined && !isProgramFor(held.get(file.path), MACHINES[file.target].elf))
    .map((file) => `[program] ${file.path} is not a program for ${file.target}`);
}

/**
 * What the newest release of `repository` (`<owner>/<name>`) says of itself.
 * Returns `{ found, doc, problems }`: `found` is false when there is no such
 * release or file; `doc` the document when it fits its schema.
 */
export async function readRelease(github, repository, { contracts }) {
  const { status, bytes } = await github.download(latestReleasePath(repository), APP_RELEASE_MAX_BYTES);
  if (status !== 200) return { found: false, problems: [`[no_release] the repository has no release with the file ${APP_RELEASE_FILE}; make one: push a tag such as v0.1.0, and the template's workflow adds the two files`] };
  if (bytes === null) return { found: true, problems: [`[too_large] ${APP_RELEASE_FILE} is larger than ${APP_RELEASE_MAX_BYTES} bytes`] };
  let doc;
  try {
    doc = parseJson(bytes);
  } catch {
    return { found: true, problems: [`[release] ${APP_RELEASE_FILE} is not JSON`] };
  }
  const wrong = contracts.appRelease(doc);
  if (!wrong.length && !(typeof doc.manifest.version === 'string' && doc.manifest.version.length <= 64 && VERSION.test(doc.manifest.version))) wrong.push('/manifest/version is not a version such as 1.2.0');
  if (wrong.length) return { found: true, problems: wrong.map((p) => `[release] ${APP_RELEASE_FILE} is not correct: ${p}`) };
  return { found: true, doc, problems: [] };
}

/**
 * Checks the release `doc` of `repository` whole, its file fetched. Returns
 * `{ problems, version }`: `version` is what the link's file keeps of it.
 */
export async function checkRelease(github, repository, doc, { contracts, owner, id }) {
  const problems = appManifestProblems(doc.manifest, { contracts, owner, id });
  if (problems.length) return { problems };
  const { version } = doc.manifest;
  const { pathname } = new URL(releaseAddress(repository, version));
  const { status, bytes } = await github.download(pathname, APP_FILE_MAX_BYTES);
  if (status !== 200) return { problems: [`[no_file] the release v${version} has no file ${APP_FILE}; its tag is v and the manifest's version`] };
  if (bytes === null) return { problems: [`[too_large] ${APP_FILE} is larger than ${APP_FILE_MAX_BYTES} bytes`] };
  if (bytes.length !== doc.file.size || sha256(bytes) !== doc.file.sha256) return { problems: [`[file] ${APP_FILE} is not the file ${APP_RELEASE_FILE} names: its size or its SHA-256 is another`] };
  const wrong = appFileProblems(bytes, doc.manifest);
  return wrong.length ? { problems: wrong } : { problems: [], version: { version, sha256: doc.file.sha256, size: doc.file.size, manifest: doc.manifest } };
}
