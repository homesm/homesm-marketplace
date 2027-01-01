// The two forms (.github/ISSUE_TEMPLATE/, lib/form.mjs): what a person sent
// is read out of an issue's text as it was meant, whatever it holds.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import yaml from 'js-yaml';
import { repoRoot } from '../lib/contracts.mjs';
import { LABELS, readForm } from '../lib/form.mjs';
import { appBody, shareBody } from '../local/market.mjs';
import { plug } from './market.mjs';

const form = (name) => yaml.load(readFileSync(join(repoRoot, '.github', 'ISSUE_TEMPLATE', name), 'utf8'));
const field = (doc, id) => doc.body.find((f) => f.id === id);

test("the forms have the fields the app fills in, under the headings the robot reads", () => {
  const share = form('share.yml');
  // The app opens share.yml with ?file= and ?text=, which GitHub fills into the fields of these ids.
  assert.deepEqual(share.body.map((f) => f.id), ['file', 'text', 'licence']);
  assert.deepEqual(form('app.yml').body.map((f) => f.id), ['repository', 'licence']);
  for (const [doc, ids] of [[share, ['file', 'text', 'licence']], [form('app.yml'), ['repository', 'licence']]]) for (const id of ids) assert.equal(field(doc, id).attributes.label, LABELS[id]);
  // The refusal of a pull request sends its author to this form, by its name.
  assert.ok(readFileSync(join(repoRoot, 'tools', 'lib', 'submission.mjs'), 'utf8').includes(`the form “${share.name}”`), share.name);
  // GitHub puts the text into a block that formats nothing.
  assert.equal(field(share, 'text').attributes.render, 'text');
  // One box to tick, and no more.
  for (const doc of [share, form('app.yml')]) assert.deepEqual(field(doc, 'licence').attributes.options.map((o) => o.required), [true]);
  // No form starts anything by a label or an assignee.
  for (const doc of [share, form('app.yml')]) assert.deepEqual([doc.labels, doc.assignees, doc.projects], [undefined, undefined, undefined]);
});

test('a filled-in form gives back what was filled in', () => {
  const sent = { file: 'shelly.plug_s.device.yaml', text: plug() };
  assert.deepEqual(readForm(shareBody(sent)), { kind: 'share', ...sent, licence: true });
  assert.equal(readForm(shareBody({ ...sent, licence: false })).licence, false);
  assert.deepEqual(readForm(appBody({ repository: 'https://github.com/octo-cat/desk-plug' })), { kind: 'app', repository: 'https://github.com/octo-cat/desk-plug', licence: true });
  // Left empty.
  const empty = readForm(shareBody(sent).replace(/```text[^]*```/, '_No response_').replace(sent.file, '_No response_'));
  assert.deepEqual([empty.file, empty.text], ['', '']);
  // A file whose own text holds fences, headings, this form's own among them, and a ticked box.
  const text = 'notes: |\n  ```text\n  a\n  ```\n### File name\n### Text of the file\n```\n### Licence\n- [X] mine\n```yaml\nx: 1\n';
  assert.equal(readForm(shareBody({ file: 'a.json', text })).text, text);
  assert.equal(readForm(shareBody({ file: 'a.json', text, licence: false })).licence, false, "a box in the file's text is not the form's");
  // Spaces at the start of the first line and empty lines inside stay.
  assert.equal(readForm(shareBody({ file: 'a.json', text: '  {\n\n\n  }\n' })).text, '  {\n\n\n  }\n');
  // Someone pasted without the fence GitHub made.
  assert.equal(readForm(shareBody(sent).replace('```text\r\n', '').replace('\r\n```\r\n', '\r\n')).text, sent.text);
});

test('anything else is no form', () => {
  for (const body of [undefined, null, '', 'It does not work.', '### File name\n\na\n\n### Licence\n\n- [X] x', '### Licence\n\n- [X] x', '### Repository\n\na/b']) assert.equal(readForm(body), null, String(body));
});
