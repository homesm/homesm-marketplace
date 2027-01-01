// What the tests share: a repository made for a test, with this
// repository's pinned contracts and lists and the test's own items, and the
// files an outside contributor would bring.

import { cpSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after } from 'node:test';
import { loadContracts, repoRoot } from '../lib/contracts.mjs';

export const contracts = loadContracts();

const temp = mkdtempSync(join(tmpdir(), 'homesm-marketplace-'));
after(() => rmSync(temp, { recursive: true, force: true }));
let count = 0;

/** A new empty folder of this test run. */
export const folder = (name = 'folder') => {
  const path = join(temp, `${name}-${++count}`);
  mkdirSync(path, { recursive: true });
  return path;
};

/** Writes files into a folder, by their places with "/" between their parts. */
export function write(root, files) {
  for (const [place, content] of Object.entries(files)) {
    const path = join(root, ...place.split('/'));
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, typeof content === 'string' || Buffer.isBuffer(content) ? content : `${JSON.stringify(content, null, 2)}\n`);
  }
  return root;
}

/** The account of an outside contributor, and of a maintainer. */
export const OCTO = { id: 583231, login: 'Octo-Cat' };
export const OTHER = { id: 900001, login: 'someone-else' };
export const MAINTAINER = { id: 42, login: 'the-owner' };

/**
 * A repository for a test: the pinned contracts, the two lists, and
 * `files` over them. `maintainers` are the accounts publishers.json
 * names.
 */
export function repository(files = {}, { maintainers = [MAINTAINER] } = {}) {
  const root = folder('repository');
  cpSync(join(repoRoot, 'contracts'), join(root, 'contracts'), { recursive: true });
  write(root, {
    'publishers.json': { homesm: { level: 'official', name: 'HomeSM', url: 'https://home-sm.com', maintainers } },
    'apps.json': [],
    'withdrawn.json': [],
    'blocked.json': [],
    ...files,
  });
  return root;
}

/**
 * The content of the branch community: `items` a Map-like object of
 * `<id>/<file>` to its content, every item shared by `by[<id>]` or Octo-Cat,
 * and `apps` the links of apps by their ids.
 */
export function community(items = {}, { by = {}, apps = {} } = {}) {
  const root = folder('community');
  for (const [place, content] of Object.entries(items)) {
    const id = place.split('/')[0];
    write(root, { [`items/${place}`]: content, [`authors/${id}.json`]: { ...(by[id] ?? OCTO), issue: 12 } });
  }
  for (const [id, app] of Object.entries(apps)) write(root, { [`apps/${id}.json`]: app });
  return root;
}

/** A copy of a repository with files changed (a content of null removes one): the tree after a pull request's merge. */
export function after_merge(base, files) {
  const root = folder('submission');
  cpSync(base, root, { recursive: true });
  for (const [place, content] of Object.entries(files)) {
    if (content === null) rmSync(join(root, ...place.split('/')), { recursive: true, force: true });
    else write(root, { [place]: content });
  }
  return root;
}

/** A device description of a plug over HTTP, as a contributor would write one. */
export const plug = ({ id = 'shelly.plug_s', title = 'Shelly Plug S', connection = 'http: {base: "http://{host}"}', settings = '  host: {type: string, format: hostname, title: Address of the plug}', maker = 'Shelly', model = 'Plug S', commands = true } = {}) => `format: 1
id: ${id}
maker: ${maker}
model: ${model}
title: ${title}
protocol: http
kind: plug
settings:
${settings}
connection:
  ${connection}
polls:
  - id: state
    every: PT30S
    http: {method: GET, path: /status}
parts:
  - id: main
    capabilities:
      - capability: onoff
        values:
          "on": {http: {poll: state, pointer: /on}}
${commands ? COMMANDS : ''}`;

/** The plug's commands; a description that writes its host out has none. */
const COMMANDS = `        commands:
          turn_on: {http: {method: GET, path: "/relay/0?turn=on"}}
          turn_off: {http: {method: GET, path: "/relay/0?turn=off"}}
`;

/** A sensor over MQTT. */
export const sensor = ({ id = 'acme.sensor', base = 'tele/{topic}', settings = '  topic: {type: string, title: Device topic}', more = '' } = {}) => `format: 1
id: ${id}
maker: Acme
model: Sensor
protocol: mqtt
kind: climate_sensor
settings:
${settings}
connection:
  mqtt:
    base_topic: "${base}"
parts:
  - id: main
    capabilities:
      - capability: temperature_measurement
        values:
          temperature: {mqtt: {topic: SENSOR, pointer: /t}}
${more}`;

/** A card's file: its document, and a page that is nobody's business here. `page` is what stands after the document. */
export const card = ({ page = '<p id="v"></p>\n<script>homesm.show(() => {});</script>\n', ...more } = {}) => `<!doctype html>
<script type="application/json" id="card">
${JSON.stringify({ format: 1, interface: 1, id: 'big_dial', name: 'Big dial', summary: 'One temperature on a large dial.', sizes: ['wide'], devices: [{ id: 'value', name: 'What it shows', capability: 'temperature_measurement' }], ...more }, null, 2)}
</script>
${page}`;

/** A page of the home screen: the garden's lights. */
export const page = (more = {}) => ({
  format: 1,
  type: 'page',
  id: 'garden',
  name: 'Garden',
  summary: "The garden's lights.",
  blanks: [{ id: 'lights', type: 'device', name: "The garden's lights", kind: 'light' }],
  cards: [{ type: 'device', device: { blank: 'lights' } }],
  ...more,
});

/** A recipe: lights on with motion. */
export const recipe = ({ id = 'hall_light', name = 'Hall light', description = 'Turns the hall light on with motion.' } = {}) => ({
  format: 1,
  type: 'recipe',
  id,
  name,
  description,
  blanks: [
    { id: 'sensor', title: 'Which motion sensor', type: 'value', capability: 'occupancy' },
    { id: 'lights', title: 'Which lights', type: 'group', capability: 'onoff', kind: 'light' },
  ],
  rule: {
    format: 1,
    type: 'rule',
    id,
    name,
    enabled: true,
    mode: { kind: 'restart' },
    when: [{ id: 'motion', kind: 'value_changes', value: { blank: 'sensor' }, to: { bool: true } }],
    then: [{ id: 'on', do: 'command', target: { blank: 'lights' }, capability: 'onoff', command: 'turn_on' }],
  },
});
