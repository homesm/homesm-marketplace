// Where an item's file lies, in the published folder and at the address homes
// read it from. One layout, written once:
//
//   items/<id>/<version>/<id>-<version>.tar           in the published folder (out/site)
//   <base>/items/<id>/<version>/<id>-<version>.tar    its address in the catalogue
//
// The file is the item's archive (lib/archive.mjs). An app's file is not
// here: it is in a release of its author's own repository,
//
//   https://github.com/<owner>/<repository>/releases/download/v<version>/homesm-app.tar
//
// Node's built-ins only.

import { archiveName } from './archive.mjs';
import { ADDRESS_CHARACTERS_MOST, APP_FILE, APP_RELEASE_FILE } from './policy.mjs';

/** The file's place in the published folder, with "/" between its parts. */
export const sitePlace = (id, version) => `items/${id}/${version}/${archiveName(id, version)}`;

/** The address the catalogue gives for the file. */
export const fileAddress = (base, id, version) => `${base}/${sitePlace(id, version)}`;

/** The address of an app's file in its author's repository, `<owner>/<name>`. */
export const releaseAddress = (repository, version) => `https://github.com/${repository}/releases/download/v${version}/${APP_FILE}`;
/** The path, on GitHub, of what an app's newest release says of itself. */
export const latestReleasePath = (repository) => `/${repository}/releases/latest/download/${APP_RELEASE_FILE}`;

/**
 * Why `base` cannot be the address homes read the published folder at, or
 * null: a plain https:// address without "/" at its end.
 */
export function baseProblem(base) {
  if (typeof base !== 'string') return 'is not text';
  let url;
  try {
    url = new URL(base);
  } catch {
    return 'is not an address';
  }
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash) return 'must be a plain https:// address';
  const written = url.origin + url.pathname.replace(/\/$/, '');
  if (written !== base) return `must be written as ${written}`;
  if (base.length > ADDRESS_CHARACTERS_MOST - 100) return 'is too long';
  return null;
}
