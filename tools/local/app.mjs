// Releases of an app, made here: the two files homesm-app.json and
// homesm-app.tar (HomeSM's docs/contracts/apps.md), from its programs and what
// its manifest says. The head of a program stands in for a real one.

import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { itemArchive, readArchive, sha256 } from '../lib/archive.mjs';
import { APP_FILE, APP_RELEASE_FILE } from '../lib/policy.mjs';

/** The programs of an app by their path, for each machine: the head of an ELF
 *  file for its processor, and nothing after it. */
export const programs = (program = 'bin/desk-plug') =>
  Object.fromEntries(
    Object.entries({ riscv64: 243, x86_64: 62, aarch64: 183 }).map(([machine, elf]) => {
      const bytes = Buffer.alloc(64);
      bytes.write('\x7fELF\x02\x01\x01', 'latin1');
      bytes.writeUInt16LE(2, 16);
      bytes.writeUInt16LE(elf, 18);
      return [`${program}.${machine}`, bytes];
    }),
  );

/** A release `{ tag, files }` of a manifest and its files (path to bytes); `alter` changes the finished archive. */
export function release(manifest, files) {
  const target = (path) => (path.startsWith(`${manifest.module.runs.program}.`) ? { target: `${path.split('.').at(-1)}-linux-musl` } : {});
  const full = { ...manifest, files: Object.entries(files).map(([path, bytes]) => ({ path, sha256: sha256(bytes), ...target(path) })) };
  const archive = itemArchive(full, new Map(Object.entries(files)));
  const said = { format: 1, kind: 'app', manifest: full, file: { sha256: sha256(archive), size: archive.length } };
  return { tag: `v${manifest.version}`, files: { [APP_RELEASE_FILE]: Buffer.from(`${JSON.stringify(said, null, 2)}\n`), [APP_FILE]: archive } };
}

/** The manifest of an app `id` in the repository `repository`, as the module template's tool makes one. */
export const appManifest = ({ id, repository, name: shown, version = '0.1.0', summary = 'Plugs that answer over HTTP: on and off.', more = {} }) => ({
  format: 1,
  id,
  name: shown,
  summary,
  version,
  item: 'module',
  publisher: { id: id.split('.')[0], name: repository.split('/')[0], url: `https://github.com/${repository.split('/')[0]}`, support: `https://github.com/${repository}/issues` },
  licence: 'Apache-2.0',
  source: `https://github.com/${repository}`,
  homesm: '>=0.1.0',
  files: [],
  module: { protocol: [1], runs: { program: 'bin/desk-plug' }, memory_mib: 16, offers: ['onoff'], setup: ['add'] },
  ...more,
});

/** An app that was built (homesm-module-template, out/dist): its release as it
 *  is, and its manifest and its files, for later releases of it. */
export function builtApp(dir) {
  for (const file of [APP_FILE, APP_RELEASE_FILE]) if (!existsSync(join(dir, file))) throw new Error(`${dir} holds no ${file}`);
  const archive = readFileSync(join(dir, APP_FILE));
  const said = readFileSync(join(dir, APP_RELEASE_FILE));
  const { entries, problem } = readArchive(archive, { asAHome: true });
  if (problem) throw new Error(`${join(dir, APP_FILE)} ${problem}`);
  const { manifest } = JSON.parse(said);
  return {
    built: { tag: `v${manifest.version}`, files: { [APP_RELEASE_FILE]: said, [APP_FILE]: archive } },
    manifest,
    files: Object.fromEntries(entries.filter((entry) => entry.name !== 'manifest.json').map((entry) => [entry.name, entry.data])),
  };
}
