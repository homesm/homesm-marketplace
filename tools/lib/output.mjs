// The folder the build writes into. The build empties its folder first, so it
// takes only a folder where nothing else can be lost: one that does not
// exist, is empty, or holds what an earlier build made.

import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';

/** A published folder of an earlier build: its catalogue.json is a catalogue. */
const isSite = (folder) => {
  try {
    const doc = JSON.parse(readFileSync(join(folder, 'catalogue.json'), 'utf8'));
    return doc !== null && typeof doc === 'object' && doc.kind === 'catalogue' && Array.isArray(doc.items);
  } catch {
    return false;
  }
};

/**
 * Why the build must not write the published folder into `out`, or null when
 * it may.
 *
 * It may when the folder does not exist, is empty, or holds what an earlier
 * build made. It never may when the folder is the repository at `root`, or a
 * folder the repository lies in.
 */
export function outputProblem(out, root) {
  const real = (path) => (existsSync(path) ? realpathSync.native(path) : resolve(path));
  const folder = real(out);
  const back = relative(folder, real(root));
  if (back === '' || (!isAbsolute(back) && back.split(sep)[0] !== '..')) {
    return 'is this repository, or a folder it lies in';
  }
  if (!existsSync(folder)) return null;
  if (!statSync(folder).isDirectory()) return 'is not a folder';
  if (readdirSync(folder).length === 0) return null;
  if (isSite(folder)) return null;
  return 'holds files that no build of the published folder made, and the build empties its folder; give it a new or an empty one';
}
