// A page someone made for their home screen: one JSON document with its
// cards, and a blank with a name wherever a card names a thing of the home it
// was made in (HomeSM's docs/contracts/pages.md). The home reads it in the
// same way (HomeSM's crates/homesm-core, shared_pages.rs); the shared cases in
// contracts/share-cases/ hold the two together.
//
// Node's built-ins only.

import { isIP } from 'node:net';
import { communityTextProblems, lookalikeProblem } from './names.mjs';
import { SUMMARY_TEXT_CHARACTERS_MOST } from './policy.mjs';

/** The most tests one condition holds, in all its levels. */
const TESTS_MOST = 5;

const quoted = (text) => JSON.stringify(text);
const count = (n, one) => (n === 1 ? one : `${n} × ${one}`);

/** What the schema's refusals mean, for whoever made the page. */
const IN_WORDS = [
  [/ must match pattern "\^\\S.*$/, ' must be text on one line, with no space at its ends'],
  [/ must match pattern "\^\[a-z\].*$/, ' must be small letters, digits and _, with a letter first, and not too long'],
  [/ must match pattern "\^https:.*$/, ' must be an address that begins with https://, without spaces or a sign-in'],
  [/^\/format must be equal to constant$/, '/format must be 1'],
  [/ boolean schema is false$/, ' is not part of this card'],
  [/ must NOT have additional properties \((part|id)\)$/, ' holds $1, which is of the home the page was made in'],
  [/ must NOT be valid$/, " is a card of the home's own, which others do not have"],
];

/** The host of a web address, as a home reads it. */
const hostOf = (url) => {
  const host = url.slice('https://'.length).split(/[/?#]/)[0];
  return (host.startsWith('[') ? host.slice(1).split(']')[0] : host.split(':')[0]).replace(/\.+$/, '').toLowerCase();
};

/** Whether a host is the machine its address is read on. */
function isOwnMachine(host) {
  if (host === 'localhost' || host.endsWith('.localhost')) return true;
  if (isIP(host) === 4) return host.startsWith('127.') || host === '0.0.0.0';
  return isIP(host) === 6 && /^\[::(1|ffff:7f[0-9a-f]{2}:[0-9a-f]{1,4})?\]$/.test(new URL(`http://[${host}]/`).hostname);
}

/** A clock's place: the home's, or a time zone's name. Only its shape is looked at, as in a home. */
const isZone = (zone) => zone === 'home' || (/^[A-Za-z]/.test(zone) && zone.split('/').length <= 3 && zone.split('/').every((part) => /^[A-Za-z0-9_+-]+$/.test(part)));

/** Every object of a page's cards that is a test of a condition, with its place. */
function* testsOf(condition, at) {
  for (const key of ['all', 'any']) for (const [i, inner] of (condition[key] ?? []).entries()) yield* testsOf(inner, `${at}/${key}/${i}`);
  if (!condition.all && !condition.any) yield [condition, at];
}

/**
 * What is wrong with a page's document, each with its place: what the schema
 * refuses, and when that is nothing, what a schema cannot say.
 */
export function pageProblems(doc, contracts) {
  // That a part of an "if" or of a choice does not fit stands beside what does not fit in it.
  const shape = contracts.page(doc).filter((p) => !/ must match ("(then|else)" schema|exactly one schema in oneOf)$/.test(p));
  if (shape.length) return [...new Set(shape.map((p) => IN_WORDS.reduce((said, [from, to]) => said.replace(from, to), p)))];

  const problems = [];
  const problem = (at, what) => problems.push(`${at}: ${what}`);
  const oneLine = (at, text = '') => {
    if (/\p{Cc}/u.test(text)) problem(at, 'holds a control character; it must be text on one line');
  };
  const kind = (at, id) => {
    if (id !== undefined && !contracts.kinds.has(id)) problem(at, `unknown kind ${id}`);
  };
  /** A value a card shows: the catalogue's, or a maker's own, which the catalogue does not hold. */
  const value = (at, { capability, value: id }) => {
    if (capability.startsWith('vendor.')) return;
    const known = contracts.capabilities.get(capability);
    if (!known) problem(`${at}/capability`, `unknown capability ${capability}`);
    else if (!known.values.has(id)) problem(`${at}/value`, `${capability} has no value ${id}`);
  };

  oneLine('/name', doc.name);
  oneLine('/summary', doc.summary);
  const blanks = new Map();
  (doc.blanks ?? []).forEach((blank, i) => {
    const at = `/blanks/${i}`;
    if (blanks.has(blank.id)) problem(`${at}/id`, `another one has the id ${blank.id}`);
    else blanks.set(blank.id, { type: blank.type, used: false });
    oneLine(`${at}/name`, blank.name);
    kind(`${at}/kind`, blank.kind);
  });
  /** A blank where a thing of this type belongs. */
  const take = (at, filled, type) => {
    if (filled === undefined) return;
    const blank = blanks.get(filled.blank);
    if (!blank) return problem(`${at}/blank`, `the page has no blank ${filled.blank}`);
    blank.used = true;
    if (blank.type !== type) problem(`${at}/blank`, `the blank ${filled.blank} is for a ${blank.type}, and a ${type} belongs here`);
  };
  const run = (at, what = {}) => {
    take(`${at}/routine`, what.routine, 'routine');
    take(`${at}/scene`, what.scene, 'scene');
  };

  const devices = new Set();
  doc.cards.forEach((card, i) => {
    const at = `/cards/${i}`;
    oneLine(`${at}/name`, card.name);
    take(`${at}/device`, card.device, 'device');
    take(`${at}/place`, card.place, 'place');
    if (card.type === 'device') {
      if (devices.has(card.device.blank)) problem(`${at}/device`, `another card of type device has the blank ${card.device.blank}`);
      devices.add(card.device.blank);
    }
    if (card.when) {
      const tests = [...testsOf(card.when, `${at}/when`)];
      if (tests.length > TESTS_MOST) problem(`${at}/when`, `holds ${tests.length} tests; at most ${TESTS_MOST}`);
      for (const [test, place] of tests) {
        if (test.value) {
          take(`${place}/value/device`, test.value.device, 'device');
          value(`${place}/value`, test.value);
        }
        if (test.time?.from !== undefined && test.time.from === test.time.to) problem(`${place}/time/to`, 'must not be the time it begins');
      }
    }
    run(`${at}/tap`, card.tap);
    run(`${at}/hold`, card.hold);

    const options = card.options ?? {};
    const inside = `${at}/options`;
    if (card.type === 'button') run(inside, options);
    if (card.type === 'device') (options.show ?? []).forEach((shown, j) => value(`${inside}/show/${j}`, shown));
    if (card.type === 'graph' || card.type === 'gauge') value(inside, options);
    (card.type === 'graph' ? (options.more ?? []) : []).forEach((more, j) => {
      take(`${inside}/more/${j}/device`, more.device, 'device');
      value(`${inside}/more/${j}`, more);
    });
    if (options.min >= options.max) problem(`${inside}/max`, 'must be above min');
    if (card.type === 'group' || card.type === 'filter') kind(`${inside}/kind`, options.kind);
    (card.type === 'clock' ? (options.zones ?? []) : []).forEach(({ zone }, j) => {
      if (!isZone(zone)) problem(`${inside}/zones/${j}/zone`, "must be home, or a time zone's name such as Europe/London");
    });
    if (card.type === 'web' && isOwnMachine(hostOf(options.url))) problem(`${inside}/url`, 'must not be an address of the machine it is read on');
    if (card.type === 'marketplace') {
      for (const [slot, list] of Object.entries(options.devices ?? {})) list.forEach((filled, j) => take(`${inside}/devices/${slot}/${j}`, filled, 'device'));
    }
  });
  for (const [id, { used }] of blanks) if (!used) problem('/blanks', `no card uses the blank ${id}`);
  return problems;
}

/** What a community page's texts may not be (lib/names.mjs): a home shows its name and its summary beside its label, and the others where a person adds it. */
export function pageTextProblems(doc) {
  const problems = communityTextProblems("the page's name", doc.name);
  if (doc.summary !== undefined) problems.push(...communityTextProblems("the page's summary", doc.summary));
  for (const [list, things] of [['blanks', doc.blanks], ['cards', doc.cards]]) {
    (things ?? []).forEach(({ name }, i) => {
      const hidden = name === undefined ? null : lookalikeProblem(name);
      if (hidden) problems.push(`[lookalike] /${list}/${i}/name ${hidden}`);
    });
  }
  return problems;
}

/** What a page asks for, shows and needs, for the summary, from its document. */
export function pageDoes(doc) {
  const types = new Map();
  for (const { type } of doc.cards) types.set(type, (types.get(type) ?? 0) + 1);
  const of = (type) => doc.cards.filter((card) => card.type === type);
  const cut = (text) => quoted([...text].length > SUMMARY_TEXT_CHARACTERS_MOST ? `${[...text].slice(0, SUMMARY_TEXT_CHARACTERS_MOST).join('')}…` : text);
  const sites = [...new Set(of('web').map((card) => card.options.url))];
  const needs = [...new Set(of('marketplace').map((card) => card.options.item))];
  return [
    `A home lists it as ${quoted(doc.name)}${doc.summary === undefined ? '' : `, explained as ${quoted(doc.summary)}`}`,
    `The person chooses: ${(doc.blanks ?? []).map((b) => `${quoted(b.name)} (a ${b.type}${b.kind ? `, the kind ${quoted(b.kind)}` : ''})`).join('; ') || 'nothing'}`,
    `Its cards: ${[...types].map(([type, n]) => count(n, type)).join(', ')}`,
    ...(of('text').length ? [`Texts it shows: ${of('text').map((card) => cut(card.options.text)).join('; ')}`] : []),
    `Web pages it shows: ${sites.map(cut).join(', ') || 'none'}`,
    ...(needs.length ? [`Cards it needs from the marketplace: ${needs.join(', ')}`] : []),
  ];
}
