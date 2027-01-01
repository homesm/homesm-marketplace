// A card someone made: one HTML file that says what it is in a JSON document
// inside it (HomeSM's docs/contracts/cards.md). The home reads that document
// in the same way (HomeSM's crates/homesm-core, cards.rs); the shared cases
// in contracts/share-cases/ hold the two together.
//
// The document is cut out by the two texts it stands between. Everything else
// in the file, its page and its script, is a stranger's: nothing here runs
// it, reads it as HTML or prints it, and it is published only inside the
// item's file (lib/archive.mjs).
//
// Node's built-ins only.

import { communityTextProblems, lookalikeProblem } from './names.mjs';

/** What stands before and after the document, written exactly so. */
const OPENS = '<script type="application/json" id="card">';
const CLOSES = '</script>';

const quoted = (text) => JSON.stringify(text);

/**
 * The document's text in a card's file. What stands before it is there as
 * spaces, with its line ends, so that a line and a column of this text are
 * those of the file. Throws when the file does not hold one document.
 */
export function cardText(html) {
  const at = html.indexOf(OPENS);
  if (at === -1) throw new Error(`it does not say what it is: write ${OPENS}, then its JSON document, then ${CLOSES}, exactly so`);
  const start = at + OPENS.length;
  const end = html.indexOf(CLOSES, start);
  if (end === -1) throw new Error(`the document that says what it is has no ${CLOSES} after it`);
  if (html.includes(OPENS, start)) throw new Error('it says twice what it is');
  // A page inside a card's page would have what a home takes from the card.
  if (/srcdoc/i.test(html)) throw new Error('it holds the word srcdoc: a card holds no other page');
  return html.slice(0, start).replace(/[^\n]/g, ' ') + html.slice(start, end);
}

/** Refuses a key that an object of `text`, which is JSON, writes twice: JSON.parse takes the last one, and a home takes neither. */
function refuseKeysTwice(text) {
  const open = [];
  for (const { 0: token, 1: key, 2: colon, index } of text.matchAll(/("(?:[^"\\]|\\.)*")(\s*:)?|[{}[\]]/g)) {
    if (token === '{' || token === '[') open.push(new Set());
    else if (token === '}' || token === ']') open.pop();
    else if (colon !== undefined) {
      const name = JSON.parse(key);
      const before = text.slice(0, index).split('\n');
      if (open.at(-1).has(name)) throw new Error(`the key ${quoted(name)} is written twice (${before.length}:${before.at(-1).length + 1})`);
      open.at(-1).add(name);
    }
  }
}

/** Reads the document of a card's file as a home does. Throws with what is wrong, and with `(line:column)` at its end where that is known. */
export function readCard(html) {
  const text = cardText(html);
  let doc;
  try {
    doc = JSON.parse(text);
  } catch (e) {
    throw new Error(e.message.replace(/ in JSON at position \d+ \(line (\d+) column (\d+)\)$/, ' ($1:$2)').replace(/\s+/g, ' '));
  }
  refuseKeysTwice(text);
  return doc;
}

/** What the schema's refusals mean, for whoever wrote the card. */
const IN_WORDS = [
  [/ must match pattern "\^\\S.*$/, ' must be text on one line, with no space at its ends'],
  [/ must match pattern "\^\[a-z\].*$/, ' must be small letters, digits and _, with a letter first, and not too long'],
  [/ must match pattern "\^#.*$/, ' must be a colour: # and six digits or small letters from a to f, such as #1769b5'],
  [/^(\/format|\/interface) must be equal to constant$/, '$1 must be 1'],
  [/ boolean schema is false$/, ' belongs to another type of setting'],
];

/**
 * What is wrong with a card's document, each with its place: what the schema
 * refuses, and when that is nothing, what a schema cannot say.
 */
export function cardProblems(doc, contracts) {
  // That a part of an "if" does not fit stands beside what does not fit in it.
  const shape = contracts.card(doc).filter((p) => !/ must match "(then|else)" schema$/.test(p));
  if (shape.length) return shape.map((p) => IN_WORDS.reduce((said, [from, to]) => said.replace(from, to), p));

  const problems = [];
  const problem = (at, what) => problems.push(`${at}: ${what}`);
  const oneLine = (at, text = '') => {
    if (/\p{Cc}/u.test(text)) problem(at, 'holds a control character; it must be text on one line');
  };
  const eachOnce = (at, list) => {
    list.forEach(({ id }, i) => {
      if (list.findIndex((other) => other.id === id) < i) problem(`${at}/${i}/id`, `another one has the id ${id}`);
    });
  };
  const { devices = [], settings = [] } = doc;
  oneLine('/name', doc.name);
  oneLine('/summary', doc.summary);
  eachOnce('/devices', devices);
  devices.forEach(({ name, capability }, i) => {
    oneLine(`/devices/${i}/name`, name);
    if (!contracts.capabilities.has(capability)) problem(`/devices/${i}/capability`, `unknown capability ${capability}`);
  });
  eachOnce('/settings', settings);
  settings.forEach(({ name, type, default: value, choices, min, max }, i) => {
    const at = `/settings/${i}`;
    oneLine(`${at}/name`, name);
    if (type === 'choice') {
      eachOnce(`${at}/choices`, choices);
      if (!choices.some(({ id }) => id === value)) problem(`${at}/default`, 'must be the id of one of its choices');
    }
    if (min >= max) problem(`${at}/max`, 'must be above min');
    else if (value < min || value > max) problem(`${at}/default`, 'must lie between min and max');
  });
  return problems;
}

/** What a community card's texts may not be (lib/names.mjs): a home shows its name and its summary beside its label, and the others where a person sets it up. */
export function cardTextProblems(doc) {
  const problems = communityTextProblems("the card's name", doc.name);
  if (doc.summary !== undefined) problems.push(...communityTextProblems("the card's summary", doc.summary));
  const plain = (at, { name }) => {
    const hidden = lookalikeProblem(name);
    if (hidden) problems.push(`[lookalike] ${at}/name ${hidden}`);
  };
  (doc.devices ?? []).forEach((device, i) => plain(`/devices/${i}`, device));
  (doc.settings ?? []).forEach((setting, i) => {
    plain(`/settings/${i}`, setting);
    (setting.choices ?? []).forEach((choice, j) => plain(`/settings/${i}/choices/${j}`, choice));
  });
  return problems;
}

/** What the manifest says of a card (HomeSM's manifest.schema.json, `card`): `entry` is its file's path in the item. */
export const cardManifest = (doc, entry) => ({
  entry,
  card_interface: doc.interface,
  reads: [...new Set((doc.devices ?? []).map((device) => device.capability))],
  ...(doc.controls ? { controls: true } : {}),
});

/** What a card is given and does, for the summary, from its document. */
export function cardDoes(doc) {
  const devices = (doc.devices ?? []).map((d) => `${quoted(d.name)} (${d.many ? 'several, each with ' : ''}the capability ${quoted(d.capability)})`);
  return [
    `A home lists it as ${quoted(doc.name)}${doc.summary === undefined ? '' : `, explained as ${quoted(doc.summary)}`}`,
    `Devices the person gives it: ${devices.join('; ') || 'none'}`,
    `Commands: ${doc.controls ? 'it sends commands to those devices' : 'none, and a home takes none from it'}`,
    'Runs in a sandbox in the browser, where it loads nothing and sends nothing',
  ];
}
