// How a value is written (lib/written.mjs): what the rule takes, js-yaml
// reads as the same text, number or truth as written, so the rule is safe
// for this check's reader; what it refuses is said with its sentence, at its
// place, before the reader's own rules.

import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import yaml from 'js-yaml';
import { readWritten, refusalText, textOnly, written } from '../lib/written.mjs';
import { contractsDir, repoRoot } from '../lib/tree.mjs';
import { SHARE_CASES } from '../lib/pinned.mjs';
import { contracts } from './market.mjs';

const places = contracts.textPlaces;

test('what the rule takes, js-yaml reads as written', () => {
  for (const raw of ['Plug One', 'PT30S', '/path?x=1', 'tele/{topic}', 'admin', 'GET', 'Plug 1_000', 'a1.2.3', 'x-12', 'SDM120-Modbus', 'Online']) {
    assert.equal(written(raw, false), 'text', raw);
    assert.deepEqual(yaml.load(`v: ${raw}\n`), { v: raw }, raw);
  }
  for (const raw of ['"3EM"', "'1_000'", '"yes"', "'12:30'", '"2021-03-04"', '""']) {
    assert.equal(written(raw, true), 'text', raw);
    assert.deepEqual(yaml.load(`v: ${raw}\n`), { v: raw.slice(1, -1) }, raw);
  }
  for (const raw of ['0', '-0', '8080', '-40', '-0.5', '0.5', '1.0', '12.25', '1000', '65535']) {
    assert.equal(written(raw, false), 'number', raw);
    // The same number: -0 is read as 0, which is the same.
    assert.ok(yaml.load(`v: ${raw}\n`).v === Number(raw), raw);
  }
  // A whole number in hex: 0x and one to eight hex digits, in either case, read by js-yaml as that number.
  for (const [raw, n] of [['0x1F', 31], ['0x1f', 31], ['0x0', 0], ['0x0156', 342], ['0x000C', 12], ['0xaBcD1234', 0xabcd1234], ['0xFFFFFFFF', 4294967295]]) {
    assert.equal(written(raw, false), 'number', raw);
    assert.equal(yaml.load(`v: ${raw}\n`).v, n, raw);
  }
  for (const raw of ['true', 'false']) {
    assert.equal(written(raw, false), 'truth', raw);
    assert.equal(yaml.load(`v: ${raw}\n`).v, raw === 'true', raw);
  }
  assert.equal(written('', false), 'empty');
});

test('what the rule refuses, and what it says', () => {
  for (const raw of ['1_000', '+12', '0o17', '0b101', '1e3', '.5', '010', '.inf', '-.inf', '.nan', '1.', '00.5', '0X1F', '-0x1F', '+0x1F', '0x1_F', '0x123456789']) assert.equal(written(raw, false), 'digits', raw);
  for (const raw of ['~', 'Yes', 'yes', 'ON', 'off', 'Null', 'null', 'NULL', 'y', 'N', 'True', 'FALSE', '2021-03-04', '12:30', '1.2.3', '192.168.1.5', '-x', '3EM', '.hidden', '0x', '0xG1']) {
    assert.equal(written(raw, false), 'quotes', raw);
  }
});

test('each value is found at its place, with its line', () => {
  const text = 'format: 1\nid: acme.x\nmodel: 1_000\ntitle:\nmaker: !!str Acme\nnotes: &n Hold it\nmore: *n\npolls:\n  - {id: s, every: 1e3}\nbody: {a: , b: 1}\n"on": {payload: }\nsettings:\n  room:\n    <<: {x: 1}\n';
  assert.deepEqual(
    readWritten(text, places).refused.map(refusalText),
    [
      '/model: a text belongs here: put the value in quotes.',
      '/title: a text belongs here: put the value in quotes.',
      '/maker: a description holds no tag, anchor, alias or merge key.',
      '/notes: a description holds no tag, anchor, alias or merge key.',
      '/more: a description holds no tag, anchor, alias or merge key.',
      '/polls/0/every: a text belongs here: put the value in quotes.',
      '/settings/room: a description holds no tag, anchor, alias or merge key.',
    ],
  );
  assert.deepEqual(
    readWritten(text, places).refused.map((r) => r.line),
    [3, 4, 5, 6, 7, 9, 14],
  );
  // Where only a text may stand, every value the rule refuses and every number or truth get one sentence; digits
  // only where a number may stand.
  for (const raw of ['0x1F', '1_000', '1000', '3EM', 'yes', 'true', '-x', '0X1F', '~', '']) {
    assert.deepEqual(readWritten(`model: ${raw}\nmatch:\n  - firmware: ${raw}\n`, places).refused.map((r) => [r.at, r.sentence]), [['/model', 'text'], ['/match/0/firmware', 'text']], raw);
  }
  assert.deepEqual(readWritten('model: !mine x\n', places).refused.map((r) => r.sentence), ['property']);
  assert.deepEqual(readWritten('unit: 0X1F\n', places).refused.map((r) => r.sentence), ['digits']);
  assert.deepEqual(readWritten('unit: 0x\n', places).refused.map((r) => r.sentence), ['quotes']);
  assert.deepEqual(readWritten('unit: 0x1F\nscale: 0x10\n', places).refused, []);
  // A key's letters are free; a value in quotes is a text; a number where a number belongs is taken.
  const ok = readWritten('"on": {yes: "1_000", 2021-03-04: \'Yes\'}\nport: 8080\n');
  assert.deepEqual(ok.refused, []);
  assert.equal(ok.kinds.get('/port'), 'number');
});

test('every description of the repository’s items is written by the rule', () => {
  const items = join(repoRoot, 'items');
  let seen = 0;
  for (const folder of readdirSync(items)) {
    for (const file of readdirSync(join(items, folder)).filter((f) => f.endsWith('.device.yaml'))) {
      const read = readWritten(readFileSync(join(items, folder, file), 'utf8'), places);
      assert.deepEqual(read.refused.map(refusalText), [], `${folder}/${file}`);
      assert.equal(read.error, null, `${folder}/${file}`);
      seen++;
    }
  }
  assert.ok(seen >= 3, `${seen} descriptions`);
});

// The forms where the three sides once read a file otherwise, each with the
// places, lines and sentences all three give (HomeSM's written.rs and the
// editor's tests hold the same table).
const FORMS = [
  ['n: [0x1F, 0X1F, 0x, 0x1_F, 0x123456789, -0x1F]\n', [['/n/1', 1, 'digits'], ['/n/2', 1, 'quotes'], ['/n/3', 1, 'digits'], ['/n/4', 1, 'digits'], ['/n/5', 1, 'digits']]],
  ['m:\n  ? k\n  : 0o1\n', [['/m/k', 3, 'digits']]],
  ['s:\n  - ? k\n    : 0o1\n', [['/s/0/k', 3, 'digits']]],
  ['? k\n: 0o1\nj: 1\n', [['/k', 2, 'digits']]],
  ['m:\n  ? k\n  :\n    0o1\n', [['/m/k', 4, 'digits']]],
  ['m:\n  ? k\n  : yes\n', [['/m/k', 3, 'quotes']]],
  ['m:\n  ? k\n  ? j\n  l: 1\n', [['/m/k', 2, 'quotes'], ['/m/j', 3, 'quotes']]],
  ['m:\n  ? [a]\n  : 0o1\n', [['/m', 3, 'digits']]],
  ['m:\n  {a: 1}: 0o1\n', [['/m', 2, 'digits']]],
  ['m:\n  [a]: 0o1\n', [['/m', 2, 'digits']]],
  ['m:\n  ? k : 0o1\n', [['/m', 2, 'quotes']]],
  ['x:\n  -\n', [['/x/0', 2, 'quotes']]],
  ['l:\n  - -\n', [['/l/0/0', 2, 'quotes']]],
  ['l:\n  - a\n  -\n  - b\n', [['/l/1', 3, 'quotes']]],
  ['m: {k: 1,000}\n', [['/m/000', 1, 'quotes']]],
  ['m: {a, b: 1}\n', [['/m/a', 1, 'quotes']]],
  ['s: [a,\n  0o1]\n', [['/s/1', 2, 'digits']]],
  ['s:\n  - [1,\n     2,\n     0o3]\n', [['/s/0/2', 4, 'digits']]],
  ['match:\n  - {mdns_txt: {ver: 2}, mdns_name: 12345}\n', [['/match/0/mdns_txt/ver', 2, 'text'], ['/match/0/mdns_name', 2, 'text']]],
  ['connection:\n  modbus: {host: 12, transport: 1}\n', [['/connection/modbus/host', 2, 'text'], ['/connection/modbus/transport', 2, 'text']]],
  ['polls:\n  - http: {body: {$arg: 1, n: 1}}\n', [['/polls/0/http/body/$arg', 2, 'text']]],
  ['--- !mine\nx: 1\n', [['', 1, 'property']]],
  ['# hi\n', []],
];

test('the forms the three sides say alike', () => {
  for (const [text, want] of FORMS) {
    assert.deepEqual(readWritten(text, places).refused.map((r) => [r.at, r.line, r.sentence]), want, JSON.stringify(text));
  }
  // What every reader takes: a byte order mark, an end marker, a directive.
  for (const text of ['\ufeffmodel: "x"\n', 'x: 1\n...\n', '%YAML 1.2\n---\nx: 1\n', '']) assert.deepEqual(readWritten(text, places).refused, [], JSON.stringify(text));
});

test('every shared case says its rule: place, line and sentence', () => {
  const dir = join(contractsDir(), SHARE_CASES);
  const list = JSON.parse(readFileSync(join(dir, 'cases.json'), 'utf8'));
  let ruled = 0;
  for (const c of list.cases.filter((x) => x.file.endsWith('.device.yaml'))) {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(readFileSync(join(dir, c.file)));
    assert.deepEqual(readWritten(text, places).refused, c.rule ?? [], c.file);
    if (c.rule) ruled++;
  }
  assert.ok(ruled >= 30, `${ruled} cases the rule refuses`);
});

test('the places where a text belongs come from the schema, as HomeSM lists them', () => {
  assert.ok(places.length >= 60, `${places.length} places`);
  for (const at of ['/model', '/match/#/mdns_name', '/match/#/mdns_txt/*', '/connection/modbus/host', '/connection/modbus/transport', '/settings/*/type']) assert.ok(places.includes(at), at);
  for (const at of ['/connection/modbus/unit', '/settings/*/default', '/format']) assert.ok(!places.includes(at), at);
  assert.ok(textOnly(places, '/match/3/mdns_txt/ver') && !textOnly(places, '/match/x/mdns_name'));
  assert.ok(textOnly(places, '/polls/0/http/body/a/$arg') && !textOnly(places, '/polls/0/http/body/id'));
});
