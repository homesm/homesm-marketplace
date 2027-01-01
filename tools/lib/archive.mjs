// An item's file: what a home fetches for one version of an item (HomeSM's
// docs/contracts/marketplace.md, "An item's file").
//
// It is a tar archive in the ustar form, not compressed, that holds
// manifest.json and every file the manifest lists, each under its `path`,
// and nothing else. A home reads it in memory and takes from it only the
// files whose SHA-256 the manifest gives.
//
// This repository writes it in one way only, so that the same manifest and
// the same files give the same bytes on every machine:
//
//   - manifest.json first: the manifest as JSON with two spaces of indent, its
//     members in the order they are written, and a line feed at its end;
//   - then the files, in the manifest's order;
//   - every header the same but for the name, the length and the checksum:
//     mode 0644, owner and group 0, time 0, no owner or group name;
//   - two blocks of zeros at the end, and nothing after them.
//
// Node's built-ins only.

import { createHash } from 'node:crypto';
import { parseJson } from './json.mjs';
import { ITEM_FILES_MOST, ITEM_MANIFEST_MAX_BYTES, ITEM_PATH_MAX_BYTES } from './policy.mjs';

const BLOCK = 512;
/** The lengths of a header's name and of the prefix that goes before it. */
const NAME_BYTES = 100;
const PREFIX_BYTES = 155;

/** The manifest's name inside an item's file. */
export const MANIFEST_NAME = 'manifest.json';

/** The SHA-256 of bytes, in lower-case hexadecimal. */
export const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');

/** The name an item's file is published under. */
export const archiveName = (id, version) => `${id}-${version}.tar`;

/**
 * A path as a tar header carries it: the name, at most 100 bytes, and before
 * it a prefix of whole parts, at most 155 bytes. Null when the path cannot be
 * divided so.
 */
function divided(path) {
  if (Buffer.byteLength(path) <= NAME_BYTES) return { prefix: '', name: path };
  for (let at = path.indexOf('/'); at !== -1; at = path.indexOf('/', at + 1)) {
    const prefix = path.slice(0, at);
    const name = path.slice(at + 1);
    if (Buffer.byteLength(prefix) <= PREFIX_BYTES && Buffer.byteLength(name) <= NAME_BYTES) return { prefix, name };
  }
  return null;
}

/**
 * Why `path` cannot be the path of a file inside an item, or null. A path is
 * relative, in parts divided by "/", none of them empty, "." or "..", without
 * a backslash, a colon or a control character, and at most 200 bytes; here
 * each part also starts with a letter, a digit or an underscore. It is only
 * ever a name inside the archive; the rule keeps it one wherever the archive
 * is unpacked.
 */
export function itemPathProblem(path) {
  if (typeof path !== 'string' || path === '') return 'is empty';
  if (Buffer.byteLength(path) > ITEM_PATH_MAX_BYTES) return `is longer than ${ITEM_PATH_MAX_BYTES} bytes`;
  if (/[\\:\u0000-\u001f\u007f-\u009f]/.test(path)) return 'holds a backslash, a colon or a control character';
  if (path.startsWith('/')) return 'is not relative';
  if (path.split('/').some((part) => part === '' || part === '.' || part === '..')) return 'has a part that is empty, "." or ".."';
  if (path.split('/').some((part) => !/^[A-Za-z0-9_]/.test(part))) return 'has a part that does not start with a letter, a digit or an underscore';
  if (asAPlace(path) === MANIFEST_NAME) return 'is the manifest itself, which a manifest does not list';
  if (!divided(path)) return `cannot be written into the archive: its last part, or the parts before it, are too long (${NAME_BYTES} and ${PREFIX_BYTES} bytes)`;
  return null;
}

/** A path as the file systems see it that tell no capital from a small letter, and pass over a dot or a space at a name's end. */
const asAPlace = (path) => path.split('/').map((part) => part.replace(/[. ]+$/, '').toLowerCase()).join('/');

/** What is wrong with the paths of an item's files, taken together. */
export function itemPathsProblems(paths) {
  const problems = [];
  const seen = new Set();
  for (const path of paths) {
    const place = asAPlace(path);
    if (seen.has(place)) problems.push(`${path} is listed twice`);
    seen.add(place);
  }
  for (const path of seen) {
    for (const other of seen) if (other.startsWith(`${path}/`)) problems.push(`${path} is a file and, in ${other}, a folder`);
  }
  return problems;
}

/** The tar archive of `entries`, each `{ name, data }`, in their order. */
export function makeArchive(entries) {
  const parts = [];
  for (const { name, data } of entries) {
    const place = divided(name);
    if (!place) throw new Error(`${name} cannot be written into a tar archive`);
    const header = Buffer.alloc(BLOCK);
    header.write(place.name, 0, 'utf8');
    header.write('0000644\0', 100, 'ascii'); // mode
    header.write('0000000\0', 108, 'ascii'); // owner
    header.write('0000000\0', 116, 'ascii'); // group
    header.write(`${data.length.toString(8).padStart(11, '0')}\0`, 124, 'ascii'); // length
    header.write('00000000000\0', 136, 'ascii'); // time
    header.write('        ', 148, 'ascii'); // the checksum's place, as spaces while it is summed
    header.write('0', 156, 'ascii'); // a plain file
    header.write('ustar\0', 257, 'ascii');
    header.write('00', 263, 'ascii');
    header.write('0000000\0', 329, 'ascii'); // device numbers: none
    header.write('0000000\0', 337, 'ascii');
    header.write(place.prefix, 345, 'utf8');
    let sum = 0;
    for (const byte of header) sum += byte;
    header.write(`${sum.toString(8).padStart(6, '0')}\0 `, 148, 'ascii');
    parts.push(header, data, Buffer.alloc((BLOCK - (data.length % BLOCK)) % BLOCK));
  }
  parts.push(Buffer.alloc(2 * BLOCK));
  return Buffer.concat(parts);
}

const octal = (field) => {
  const text = field.toString('latin1').replace(/^ +/, '').replace(/[\0 ][^]*$/, '');
  if (text === '') return 0;
  return /^[0-7]{1,15}$/.test(text) ? Number.parseInt(text, 8) : null;
};
const text = (field) => {
  const end = field.indexOf(0);
  return new TextDecoder('utf-8', { fatal: true }).decode(end === -1 ? field : field.subarray(0, end));
};

/**
 * Reads a tar archive. Returns `{ entries, problem }`: the plain files in
 * their order, each `{ name, data }`, or why the bytes are not an archive of
 * plain files. Anything that is not a plain file refuses the archive: a
 * folder, a link, a device, a header of another form.
 *
 * With `asAHome` it is read as a home reads any item's file, for an app's,
 * which this repository did not write: a name may begin with "./", and the
 * entry of a folder and a pax header are passed over.
 */
export function readArchive(bytes, { asAHome = false } = {}) {
  const refused = (problem) => ({ entries: [], problem });
  if (bytes.length === 0 || bytes.length % BLOCK !== 0) return refused('is not a tar archive: its length is not a multiple of 512 bytes');
  const entries = [];
  let at = 0;
  let ended = false;
  while (at + BLOCK <= bytes.length) {
    const header = bytes.subarray(at, at + BLOCK);
    at += BLOCK;
    if (header.every((byte) => byte === 0)) {
      ended = true;
      break;
    }
    let sum = 0;
    header.forEach((byte, i) => {
      sum += i >= 148 && i < 156 ? 32 : byte;
    });
    if (octal(header.subarray(148, 156)) !== sum) return refused("is not a tar archive: a header's checksum is wrong");
    const size = octal(header.subarray(124, 136));
    if (size === null) return refused('is not a tar archive: a length cannot be read');
    const padded = Math.ceil(size / BLOCK) * BLOCK;
    if (padded > bytes.length - at) return refused('is not a tar archive: it ends before its last file does');
    const kind = String.fromCharCode(header[156]);
    if (asAHome && ['5', 'x', 'g'].includes(kind)) {
      at += padded;
      continue;
    }
    if (kind !== '0' && !(asAHome && kind === '\0')) return refused('holds an entry that is not a plain file');
    let name;
    try {
      name = text(header.subarray(0, NAME_BYTES));
      const ustar = header.subarray(257, 262).toString('latin1') === 'ustar';
      const prefix = ustar ? text(header.subarray(345, 345 + PREFIX_BYTES)) : '';
      if (prefix !== '') name = `${prefix}/${name}`;
    } catch {
      return refused('holds a name that is not UTF-8');
    }
    if (asAHome && name.startsWith('./')) name = name.slice(2);
    entries.push({ name, data: bytes.subarray(at, at + size) });
    at += padded;
  }
  if (!ended || bytes.subarray(at).some((byte) => byte !== 0)) return refused('is not a tar archive: it does not end as one');
  return { entries, problem: null };
}

/** The bytes of manifest.json inside an item's file. */
export const manifestBytes = (manifest) => Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`, 'utf8');

/**
 * The item's file of `manifest`. `files` gives each file's bytes by the path
 * the manifest lists it under.
 */
export function itemArchive(manifest, files) {
  return makeArchive([{ name: MANIFEST_NAME, data: manifestBytes(manifest) }, ...manifest.files.map((file) => ({ name: file.path, data: files.get(file.path) }))]);
}

/**
 * Why `bytes` are not the item's file of `manifest`, or null.
 *
 * The bytes are read as data. Each file the manifest lists must be in them
 * with the SHA-256 the manifest gives; then the archive is made here, from
 * the manifest and those files, and the bytes must be that archive, byte for
 * byte. So whoever made the bytes decided nothing: not a file, not a name,
 * not the manifest inside.
 */
export function itemArchiveProblem(manifest, bytes) {
  const { entries, problem } = readArchive(bytes);
  if (problem) return problem;
  const held = new Map();
  for (const { name, data } of entries) {
    if (held.has(name)) return `holds ${name} twice`;
    held.set(name, data);
  }
  const files = new Map();
  for (const file of manifest.files) {
    const data = held.get(file.path);
    if (data === undefined) return `does not hold ${file.path}, which the manifest lists`;
    const found = sha256(data);
    if (found !== file.sha256) return `holds ${file.path} with the SHA-256 ${found}; the manifest says ${file.sha256}`;
    files.set(file.path, data);
  }
  if (!itemArchive(manifest, files).equals(bytes)) {
    return 'is not the archive of the manifest and its files as this repository writes it (manifest.json first, then the files in the manifest\'s order, and nothing else)';
  }
  return null;
}

const isObject = (x) => x !== null && typeof x === 'object' && !Array.isArray(x);

/**
 * Opens an item's file as a home does, and holds it to the one way this
 * repository writes it. Returns `{ manifest, files, problem }`: the manifest
 * inside and each file's bytes by its path, or why the bytes are not an
 * item's file.
 */
export function openItemArchive(bytes) {
  const refused = (problem) => ({ manifest: null, files: new Map(), problem });
  const { entries, problem } = readArchive(bytes);
  if (problem) return refused(problem);
  const inside = entries.find((entry) => entry.name === MANIFEST_NAME);
  if (!inside) return refused(`holds no ${MANIFEST_NAME}`);
  if (inside.data.length > ITEM_MANIFEST_MAX_BYTES) return refused(`holds a ${MANIFEST_NAME} of more than ${ITEM_MANIFEST_MAX_BYTES} bytes`);
  let manifest;
  try {
    manifest = parseJson(inside.data);
  } catch (e) {
    return refused(`holds a ${MANIFEST_NAME} that cannot be read: ${e.message}`);
  }
  const listed = isObject(manifest) && Array.isArray(manifest.files) && manifest.files.every((f) => isObject(f) && typeof f.path === 'string' && typeof f.sha256 === 'string');
  if (!listed) return refused(`holds a ${MANIFEST_NAME} that lists no files`);
  if (manifest.files.length < 1 || manifest.files.length > ITEM_FILES_MOST) return refused(`lists ${manifest.files.length} files; an item holds 1 to ${ITEM_FILES_MOST}`);
  for (const file of manifest.files) {
    const wrong = itemPathProblem(file.path);
    if (wrong) return refused(`lists the path ${JSON.stringify(file.path)}, which ${wrong}`);
  }
  const [twice] = itemPathsProblems(manifest.files.map((f) => f.path));
  if (twice) return refused(`lists its files wrongly: ${twice}`);
  const wrong = itemArchiveProblem(manifest, bytes);
  if (wrong) return refused(wrong);
  return { manifest, files: new Map(entries.filter((entry) => entry.name !== MANIFEST_NAME).map((entry) => [entry.name, entry.data])), problem: null };
}
