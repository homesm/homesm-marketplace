// Where this repository is, and where the main project's tree is when it is
// on the same machine: HOMESM_TREE, or ../homesm beside this repository.
//
// Nothing a check or a build does needs the main project: what they read of
// HomeSM's contracts is the pinned copy in contracts/ (lib/contracts.mjs).
// The tree is read by tools/pin-contracts.mjs, which makes that copy, and by
// the tests that compare the copy with it when it is there.
//
// Node's built-ins only.

import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');

/** The main project's tree, which may not be there. */
export const treeDir = (root = repoRoot) => resolve(process.env.HOMESM_TREE || join(root, '..', 'homesm'));

/** The pinned copy of HomeSM's contracts in the repository at `root`. */
export const contractsDir = (root = repoRoot) => join(root, 'contracts');
