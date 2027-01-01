// What the files of a data item must be, beyond their schema: the checks that
// HomeSM's contract pages name for a device description
// (docs/contracts/device-descriptions.md, "Checks") and for a recipe
// (docs/contracts/rules.md, "Recipes"), as the main project's
// tools/contracts/validate.mjs makes them for its own examples. Types, units
// in expressions and where a blank may stand are checked by the core when a
// recipe is saved, not here.

import { coded } from './codes.mjs';
import { announcedPattern } from './pattern.mjs';

/** The fixed characters a pattern must begin with, in each of its alternatives, to narrow a generic service type. */
export const NARROW = 3;

const visit = (node, path, fn) => {
  if (Array.isArray(node)) node.forEach((x, i) => visit(x, `${path}/${i}`, fn));
  else if (node && typeof node === 'object') {
    fn(node, path);
    for (const [k, v] of Object.entries(node)) visit(v, `${path}/${k}`, fn);
  }
};

const isVendor = (capability) => capability.startsWith('vendor.');

/**
 * One mDNS entry of `match`, as HomeSM reads it: the problems of its
 * patterns (each in the module's subset, anchored as a whole, small), and
 * whether it narrows a generic service type (an exact TXT value, or a
 * pattern that begins with NARROW fixed characters in each alternative).
 * `starts`: the fixed starts of its name's pattern, null without a name.
 */
export function readMdnsEntry(m, i, generic) {
  const problems = [];
  let narrowed = false;
  let starts = null;
  const narrows = (s) => s.every((x) => [...x].length >= NARROW);
  if (typeof m.mdns_name === 'string') {
    const p = announcedPattern(m.mdns_name);
    if (p.problem) problems.push(`/match/${i}/mdns_name: pattern ${m.mdns_name}: ${p.problem}`);
    else {
      narrowed ||= narrows(p.starts);
      starts = p.starts;
    }
  }
  for (const [k, v] of Object.entries(m.mdns_txt ?? {})) {
    if (typeof v !== 'string' || v === '*') continue;
    if (v.length >= 2 && v.startsWith('^') && v.endsWith('$')) {
      const p = announcedPattern(v);
      if (p.problem) problems.push(`/match/${i}/mdns_txt/${k}: pattern ${v}: ${p.problem}`);
      else narrowed ||= narrows(p.starts);
    } else narrowed = true;
  }
  if (generic.has(m.mdns_service) && !narrowed && problems.length === 0) {
    problems.push(`/match/${i}: ${m.mdns_service} is a generic service type that many kinds of device announce; narrow it with an exact value of mdns_txt, or with a pattern of mdns_name or mdns_txt that begins with at least ${NARROW} fixed characters in each of its alternatives`);
  }
  return { problems, starts };
}

/** A device description that already fits its schema. Returns the problems. */
export function descriptionProblems(doc, contracts) {
  const { capabilities, kinds } = contracts;
  const problems = [];
  const problem = (msg) => problems.push(coded('schema', msg));

  if (!kinds.has(doc.kind)) problem(`unknown kind ${doc.kind}`);
  // How the device is found on the network, as HomeSM reads it
  // (docs/contracts/device-descriptions.md, "Finding a device on the
  // network"): the schema holds an entry to one way of finding; a pattern of
  // mdns_name or mdns_txt is in the module's subset, anchored as a whole and
  // small (lib/pattern.mjs); a generic service type is narrowed by an exact
  // TXT value or a pattern that begins with NARROW fixed characters in each
  // alternative; a description with an mDNS entry takes its host from one
  // setting.
  const mdns = (doc.match ?? []).map((m, i) => [m, i]).filter(([m]) => typeof m?.mdns_service === 'string');
  for (const [m, i] of mdns) for (const p of readMdnsEntry(m, i, contracts.mdns.generic).problems) problem(p);
  if (mdns.length) {
    const host = doc.protocol === 'http' ? String(doc.connection?.http?.base ?? '').replace(/^https?:\/\//, '').split('/')[0].replace(/:[^:\]]*$/, '') : doc.protocol === 'modbus' ? String(doc.connection?.modbus?.host ?? '') : null;
    if (host === null) problem('/match: an mDNS entry is for an HTTP or a Modbus description');
    else if (!/^\{[a-z][a-z0-9_]{0,31}\}$/.test(host)) problem('/match: a device found on the network takes its address in one setting that is the whole host, as {host}');
  }
  const polls = new Set((doc.polls ?? []).map((p) => p.id));
  const settings = new Set(Object.keys(doc.settings ?? {}));
  visit(doc.connection ?? {}, '/connection', (node, path) => {
    for (const [k, v] of Object.entries(node)) {
      if (typeof v !== 'string') continue;
      for (const m of v.matchAll(/\{([a-z][a-z0-9_]*)\}/g)) {
        if (!settings.has(m[1])) problem(`${path}/${k}: no setting named ${m[1]}`);
      }
    }
  });
  const binding = (path, b) => {
    const key = Object.keys(b)[0];
    if (key !== doc.protocol) problem(`${path}: a ${key} binding in a ${doc.protocol} description`);
    if (key === 'http' && b.http.poll !== undefined && !polls.has(b.http.poll)) problem(`${path}: no poll named ${b.http.poll}`);
    return b[key] ?? {};
  };
  const args = (path, template, allowed) =>
    visit(template, path, (node, p) => {
      if (typeof node.$arg === 'string' && !allowed.has(node.$arg)) problem(`${p}: the command has no argument ${node.$arg}`);
    });

  const partIds = new Set();
  doc.parts.forEach((part, i) => {
    const pp = `/parts/${i}`;
    if (partIds.has(part.id)) problem(`${pp}: part ${part.id} is listed twice`);
    partIds.add(part.id);
    if (part.kind && !kinds.has(part.kind)) problem(`${pp}: unknown kind ${part.kind}`);
    part.capabilities.forEach((use, j) => {
      const cp = `${pp}/capabilities/${j}`;
      if (isVendor(use.capability)) return;
      const cap = capabilities.get(use.capability);
      if (!cap) {
        problem(`${cp}: unknown capability ${use.capability}`);
        return;
      }
      for (const f of use.features ?? []) if (!cap.features.has(f)) problem(`${cp}: ${use.capability} has no feature ${f}`);
      for (const v of Object.keys(use.limits ?? {})) if (!cap.values.has(v)) problem(`${cp}/limits: ${use.capability} has no value ${v}`);
      for (const [v, b] of Object.entries(use.values ?? {})) {
        if (!cap.values.has(v)) problem(`${cp}/values: ${use.capability} has no value ${v}`);
        binding(`${cp}/values/${v}`, b);
      }
      for (const [c, b] of Object.entries(use.commands ?? {})) {
        const command = cap.commands.get(c);
        if (!command) problem(`${cp}/commands: ${use.capability} has no command ${c}`);
        const allowed = new Set((command?.args ?? []).map((a) => a.id));
        const sent = binding(`${cp}/commands/${c}`, b);
        args(`${cp}/commands/${c}`, sent, allowed);
        // A command's path takes its arguments and the settings, as HomeSM's
        // contract says (a password there is refused by the guard, lib/guard.mjs).
        if (doc.protocol === 'http') {
          for (const m of String(sent.path ?? '').matchAll(/\{([a-z][a-z0-9_]*)\}/g)) {
            if (!allowed.has(m[1]) && !settings.has(m[1])) problem(`${cp}/commands/${c}: the command has no argument or setting ${m[1]}`);
          }
        }
      }
      for (const [e, b] of Object.entries(use.events ?? {})) {
        if (!cap.events.has(e)) problem(`${cp}/events: ${use.capability} has no event ${e}`);
        binding(`${cp}/events/${e}`, b);
      }
    });
  });
  return problems;
}

/** A recipe document that already fits its schema. Returns the problems. */
export function recipeProblems(doc, contracts) {
  const { capabilities, kinds, units } = contracts;
  const problems = [];
  const problem = (msg) => problems.push(coded('schema', msg));
  const quantityOf = (unit) => units.get(unit)?.quantity;

  const checkArgs = (path, spec, given, what) => {
    const declared = new Map((spec ?? []).map((a) => [a.id, a]));
    for (const [name, value] of Object.entries(given ?? {})) {
      const a = declared.get(name);
      if (!a) {
        problem(`${path}: ${what} has no argument ${name}`);
        continue;
      }
      if (value && typeof value === 'object' && 'number' in value && a.unit && value.unit && quantityOf(value.unit) !== quantityOf(a.unit)) {
        problem(`${path}/${name}: ${value.unit} does not measure the same as ${a.unit}`);
      }
      if (value && typeof value === 'object' && 'option' in value && a.options && !a.options.includes(value.option)) {
        problem(`${path}/${name}: ${value.option} is not one of ${a.options.join(', ')}`);
      }
    }
    for (const a of spec ?? []) if (a.required && !(a.id in (given ?? {}))) problem(`${path}: argument ${a.id} is required`);
  };

  const ids = new Map();
  const blanksUsed = new Set();
  visit(doc, '', (node, path) => {
    // The capability catalogue, wherever an object names a capability.
    if (typeof node.unit === 'string' && 'number' in node && !units.has(node.unit)) problem(`${path}: unknown unit ${node.unit}`);
    if (typeof node.capability === 'string' && !isVendor(node.capability)) {
      const cap = capabilities.get(node.capability);
      if (!cap) problem(`${path}: unknown capability ${node.capability}`);
      else {
        if (typeof node.value === 'string' && !cap.values.has(node.value)) problem(`${path}: ${node.capability} has no value ${node.value}`);
        if (typeof node.command === 'string') {
          const c = cap.commands.get(node.command);
          if (!c) problem(`${path}: ${node.capability} has no command ${node.command}`);
          else if (node.args && !Array.isArray(node.args)) checkArgs(path, c.args, node.args, `command ${node.command}`);
        }
        if (typeof node.event === 'string') {
          const e = cap.events.get(node.event);
          if (!e) problem(`${path}: ${node.capability} has no event ${node.event}`);
          else if (node.data && !Array.isArray(node.data)) checkArgs(path, e.data, node.data, `event ${node.event}`);
        }
      }
    }
    // Triggers and steps have ids of their own, each used once.
    if (typeof node.id === 'string' && (('kind' in node && !('title' in node)) || 'do' in node)) {
      if (ids.has(node.id)) problem(`${path}: id ${node.id} is also used at ${ids.get(node.id)}`);
      else ids.set(node.id, path);
    }
    if (typeof node.blank === 'string') blanksUsed.add(node.blank);
    const isGroup = typeof node.kind === 'string' && typeof node.place === 'string' && !('id' in node);
    if (isGroup && !kinds.has(node.kind)) problem(`${path}: unknown kind ${node.kind}`);
  });

  const declared = new Set(doc.blanks.map((b) => b.id));
  if (declared.size !== doc.blanks.length) problem('a blank is declared twice');
  for (const b of blanksUsed) if (!declared.has(b)) problem(`blank ${b} is used but not declared`);
  for (const b of declared) if (!blanksUsed.has(b)) problem(`blank ${b} is declared but not used`);
  for (const b of doc.blanks) {
    if (b.capability && !isVendor(b.capability) && !capabilities.has(b.capability)) problem(`blank ${b.id}: unknown capability ${b.capability}`);
    if (b.kind && !kinds.has(b.kind)) problem(`blank ${b.id}: unknown kind ${b.kind}`);
  }
  for (const { code, at, what } of recipeRefusals(doc)) problems.push(coded(code, `${at}: ${what}; a recipe is used in a home it does not know, so it names nothing of one by its id: a blank stands where the person picks`));
  return problems;
}

const escaped = (key) => key.replace(/~/g, '~0').replace(/\//g, '~1');

/**
 * What in a recipe names a thing of a home by its id, and the rule's own
 * settings of a home: `{ code, at, what }` each, `at` a JSON pointer. The same
 * fields HomeSM's Share check refuses with the same codes (HomeSM's
 * crates/homesm-rules, share.rs; docs/contracts/marketplace.md, "Sharing from
 * the app").
 */
export function recipeRefusals(doc) {
  const out = [];
  const rule = doc?.rule;
  if (rule && typeof rule === 'object' && !Array.isArray(rule)) {
    for (const [key, code, what] of [
      ['labels', 'labels', "the rule's labels are a home's own"],
      ['quiet_hours', 'quiet_hours', "the rule's quiet hours are a home's own"],
      ['recipe_answers', 'recipe_answers', 'the answers a home gave to a recipe'],
      ['recipe', 'names_recipe', 'the recipe a rule of a home was made from'],
    ]) {
      if (key in rule) out.push({ code, at: `/rule/${key}`, what });
    }
  }
  const walk = (node, at, parent) => {
    if (Array.isArray(node)) return node.forEach((x, i) => walk(x, `${at}/${i}`, parent));
    if (!node || typeof node !== 'object') return;
    for (const [k, v] of Object.entries(node)) {
      const here = `${at}/${escaped(k)}`;
      const text = typeof v === 'string';
      let found = null;
      if (k === 'device' && text) found = parent === 'service' || parent === 'ai' ? ['names_service', `names the online service ${JSON.stringify(v)}`] : ['names_device', `names the device ${JSON.stringify(v)}`];
      else if (k === 'tools' && Array.isArray(v)) found = ['names_device', 'names devices for the AI model'];
      else if (k === 'place' && text) found = v.startsWith('z_') ? ['names_zone', `names the zone ${JSON.stringify(v)}`] : ['names_place', `names the place ${JSON.stringify(v)}`];
      else if (k === 'person' && text && v.startsWith('u_')) found = ['names_person', `names the person ${JSON.stringify(v)}`];
      else if ((k === 'who' || k === 'to') && Array.isArray(v)) found = ['names_person', 'names people of a home'];
      else if (k === 'rule' && text) found = ['names_rule', `names the rule ${JSON.stringify(v)}`];
      else if (k === 'routine' && text) found = ['names_routine', `names the routine ${JSON.stringify(v)}`];
      else if (k === 'scene' && text) found = ['names_scene', `names the scene ${JSON.stringify(v)}`];
      else if (k === 'webhook' && text) found = ['names_webhook', `names the webhook ${JSON.stringify(v)}`];
      else if (k === 'headers') found = ['web_request_header', 'a web request sets headers, which may hold a key; a secret header is the web service’s, set up in its module'];
      if (found) out.push({ code: found[0], at: here, what: found[1] });
      else walk(v, here, k);
    }
  };
  // A blank's default is an expression, which may name a thing of a home as the rule may.
  if (Array.isArray(doc?.blanks)) doc.blanks.forEach((blank, i) => {
    if (blank && typeof blank === 'object' && 'default' in blank) walk(blank.default, `/blanks/${i}/default`, null);
  });
  if (rule) walk(rule, '/rule', null);
  return out;
}
