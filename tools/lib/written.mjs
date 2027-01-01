// How a value is written (HomeSM's docs/contracts/device-descriptions.md,
// "How a value is written"): one rule by a value's letters, the same as
// HomeSM's own (the module for described devices and Share, written.rs, and
// the description editor, written.ts), held to them by the shared cases
// (contracts/share-cases/, each refusal's place, line and sentence under
// "rule"). The check applies it to every value of a description's file
// before the YAML reader's own rules: what breaks it is `schema`, at the
// value's place, with one of four sentences.
//
// The rule never asks how a reader reads a value. It looks at each value's
// raw text: js-yaml, the reader this check uses, tells a listener where each
// node opens and closes in the text, and the text between is the value as
// it is written, with its tag or anchor before it, an alias's `*`, and its
// quotes or its block's `|` or `>`.
//
// What the listener does not say, the walk works out from the text between
// two nodes: a node that opens where its parent's content opens, before any
// other child, is the parent read once more or the parent's first key (a
// colon after it on its line says which); a node after `?` is a key; a key
// with no `:` before the next node has an empty value; each `-` of a block
// list with no node after it is an empty item.

import yaml from 'js-yaml';

/** The sentences, after `{field}: `, the same on the three sides. */
export const SENTENCE = {
  quotes: 'write this value in quotes. A text that begins with a digit, +, -, . or ~, or is yes, no, on, off, true, false, y, n or null, needs quotes.',
  digits: 'write this number in plain digits, such as 8080 or -0.5.',
  property: 'a description holds no tag, anchor, alias or merge key.',
  text: 'a text belongs here: put the value in quotes.',
};

/** The words that are no text without quotes, in any case. */
const RESERVED = new Set(['true', 'false', 'yes', 'no', 'on', 'off', 'y', 'n', 'null']);

/** A number in plain decimal: an optional -, digits with no leading zero (a lone 0 is one), optionally . and digits. */
const PLAIN_DECIMAL = /^-?(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/;

/** A whole number in hex: 0x and one to eight hex digits, in either case, with nothing before it. */
const HEX = /^0x[0-9a-fA-F]{1,8}$/;

/**
 * A number in another form: with +, an exponent or _, in hex otherwise than HEX takes (0X, a sign, _, more than
 * eight digits), octal or binary, with a leading zero or . first, or .inf and .nan.
 */
const OTHER_NUMBER = /^(?:[-+]?(?:0[xX][0-9a-fA-F_]+|0o[0-7_]+|0b[01_]+|(?:[0-9][0-9_]*(?:\.[0-9_]*)?|\.[0-9][0-9_]*)(?:[eE][-+]?[0-9]+)?|\.(?:inf|Inf|INF))|\.(?:nan|NaN|NAN))$/;

/**
 * The rule for one value: 'text', 'number', 'truth' or 'empty', or what is
 * said of it, 'quotes' or 'digits'. `quoted`: in quotes or written as a block.
 */
export function written(raw, quoted) {
  if (quoted) return 'text';
  if (raw === '') return 'empty';
  if (PLAIN_DECIMAL.test(raw) || HEX.test(raw)) return 'number';
  if (raw === 'true' || raw === 'false') return 'truth';
  if (/^[0-9+\-.~]/.test(raw)) return OTHER_NUMBER.test(raw) ? 'digits' : 'quotes';
  if (RESERVED.has(raw.toLowerCase())) return 'quotes';
  return 'text';
}

/** Whether a place is in a payload or a body, where a value may be empty and any field may hold a number. */
const inPayload = (at) => at.split('/').some((step) => step === 'payload' || step === 'body');

// ---------------------------------------------------------------- where a text belongs

const typeOf = (v) => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v === 'number' ? 'number' : typeof v === 'boolean' ? 'boolean' : typeof v === 'string' ? 'string' : 'object');

/**
 * The places where a description's schema takes only a text, outside a
 * payload or a body: JSON pointers with `#` for any item of a list and `*`
 * for any name, sorted. `load(file)` gives a schema file of the pinned
 * contracts by its name. HomeSM's module holds the same list
 * (written.rs, TEXT_PLACES), derived from the same schema by its test.
 */
export function textPlaces(load, file = 'device-description.schema.json') {
  const resolve = (ref, from) => {
    const [f, fragment = ''] = ref.split('#');
    const name = f || from;
    let node = load(name);
    for (const step of fragment.split('/').filter(Boolean)) node = node?.[step];
    return [node, name];
  };
  const types = (node, from, seen) => {
    if (!node || typeof node !== 'object') return null;
    let t = null;
    const and = (s) => {
      if (s !== null) t = t === null ? s : new Set([...t].filter((x) => s.has(x)));
    };
    if (typeof node.$ref === 'string' && !seen.includes(node.$ref)) {
      const [target, name] = resolve(node.$ref, from);
      and(types(target, name, [...seen, node.$ref]));
    }
    if (node.type !== undefined) and(new Set([].concat(node.type).map((x) => (x === 'integer' ? 'number' : x))));
    if (Array.isArray(node.enum)) and(new Set(node.enum.map(typeOf)));
    if ('const' in node) and(new Set([typeOf(node.const)]));
    for (const k of ['oneOf', 'anyOf']) {
      if (!Array.isArray(node[k])) continue;
      const all = node[k].map((x) => types(x, from, seen));
      if (!all.includes(null)) and(new Set(all.flatMap((s) => [...s])));
    }
    for (const x of node.allOf ?? []) and(types(x, from, seen));
    return t;
  };
  const places = new Map();
  const walk = (node, at, from, seen) => {
    if (!node || typeof node !== 'object') return;
    if (typeof node.$ref === 'string' && !seen.includes(node.$ref)) {
      const [target, name] = resolve(node.$ref, from);
      walk(target, at, name, [...seen, node.$ref]);
    }
    const add = (child, step) => {
      if (step === 'payload' || step === 'body') return;
      const place = `${at}/${step}`;
      const t = types(child, from, seen);
      const before = places.get(place);
      places.set(place, before === undefined ? t : before === null || t === null ? null : new Set([...before, ...t]));
      walk(child, place, from, seen);
    };
    for (const [k, v] of Object.entries(node.properties ?? {})) add(v, k);
    for (const v of Object.values(node.patternProperties ?? {})) add(v, '*');
    if (node.additionalProperties && typeof node.additionalProperties === 'object') add(node.additionalProperties, '*');
    if (node.items && typeof node.items === 'object' && !Array.isArray(node.items)) add(node.items, '#');
    for (const k of ['oneOf', 'anyOf', 'allOf']) for (const x of node[k] ?? []) walk(x, at, from, seen);
    for (const k of ['if', 'then', 'else']) if (node[k] && typeof node[k] === 'object') walk(node[k], at, from, seen);
  };
  walk(load(file), '', file, []);
  return [...places].filter(([, t]) => t && t.size === 1 && t.has('string')).map(([at]) => at).sort();
}

/** Whether the schema takes only a text at a place: one of `places`, or an argument (`$arg`) named in a payload or a body. */
export function textOnly(places, at) {
  if (inPayload(at)) return at.split('/').at(-1) === '$arg';
  const steps = at.split('/');
  return places.some((pattern) => {
    const wanted = pattern.split('/');
    return wanted.length === steps.length && wanted.every((w, i) => w === steps[i] || w === '*' || (w === '#' && /^[0-9]+$/.test(steps[i])));
  });
}

// ---------------------------------------------------------------- the walk

const escaped = (key) => String(key).replace(/~/g, '~0').replace(/\//g, '~1');

const space = (c) => c === ' ' || c === '\t' || c === '\r' || c === '\n';

/** The first character of a node's content from `i`: past spaces, line ends and comments. */
function contentAt(text, i) {
  for (;;) {
    while (i < text.length && space(text[i])) i++;
    if (text[i] !== '#') return i;
    while (i < text.length && text[i] !== '\n') i++;
  }
}

/** Whether a node that ends at `i` is a key: a colon follows it on its line. */
function keyAt(text, i) {
  while (text[i] === ' ' || text[i] === '\t') i++;
  return text[i] === ':';
}

/** Whether the node read from `i` follows the `?` of an explicit key. */
function afterQuestion(text, i) {
  while (i > 0 && space(text[i - 1])) i--;
  return text[i - 1] === '?' && (i - 1 === 0 || space(text[i - 2]) || '{[,'.includes(text[i - 2]));
}

/** The text between two nodes with its comments taken out. */
const between = (text, a, b) => text.slice(a, b).replace(/(^|[ \t\n])#[^\n]*/g, '$1');

/**
 * Reads a description's text with js-yaml and holds every value to the rule.
 * `places` are the places where the schema takes only a text (textPlaces).
 *
 * Returns `{ doc, error, refused, kinds }`: `doc` what the reader read (when
 * it could), `error` its first line when it could not, `refused` each value
 * the rule refuses as `{ at, line, sentence }` in the order of the file
 * (`at` a JSON pointer, `line` from 1, `sentence` a key of SENTENCE),
 * `kinds` what the rule took each value as, by its pointer, and `lines` the
 * line each value stands in, by its pointer.
 *
 * A key is a name, whatever its form: of a key only a tag, an anchor, an
 * alias or a plain `<<` is refused, said at its mapping's place. A key that
 * is a list or a mapping has no place of its own, so its value is said at
 * its mapping's place too. An empty value of a key stands at the key.
 */
export function readWritten(text, places = []) {
  const found = [];
  const kinds = new Map();
  const lines = new Map();
  const lineOf = (i) => text.slice(0, i).split('\n').length;
  /** The line of what ends at `i`: of its last character that is not a space. */
  const lineBefore = (i) => {
    let j = i;
    while (j > 0 && space(text[j - 1])) j--;
    return lineOf(Math.max(0, j - 1));
  };
  const refuse = (at, line, sentence, pos) => {
    // A node the reader reads twice (after a tag or an anchor) is said once.
    if (!found.some((r) => r.at === at && r.line === line && r.sentence === sentence)) found.push({ at, line, sentence, pos });
  };
  // Where only a text may stand, every value the rule refuses but for a property, and every number or truth, gets one sentence.
  const said = (at, sentence) => (textOnly(places, at) ? 'text' : sentence);
  const empty = (at, line, pos, name) => {
    if (!name && !inPayload(at)) refuse(at, line, said(at, 'quotes'), pos);
  };
  // A block list's items with no node of their own: one for each `-` beyond the one before the next node.
  const emptyItems = (parent, to, next) => {
    const region = between(text, parent.scan, to);
    const dashes = [...region.matchAll(/(?:^|[ \t\n])-(?=[ \t\n]|$)/g)].map((m) => parent.scan + m.index + m[0].length - 1);
    for (const at of next ? dashes.slice(0, -1) : dashes) empty(`${parent.at}/${parent.count++}`, lineOf(at), at, parent.name);
  };
  const shapeOf = (node) => {
    if (node.shape) return node.shape;
    const c = text[node.content];
    const after = text[node.content + 1];
    if (c === '{') return 'map';
    if (c === '[') return 'seq';
    if (c === '-' && (after === undefined || space(after))) return 'block-seq';
    if (c === '?' && (after === undefined || space(after))) return 'map';
    return null;
  };
  // Each open node: where it opens and where its content begins, its pointer, what it is to its parent.
  const stack = [];
  // Only the file's first document is looked at; a second is the reader's to refuse.
  let first = true;
  const listener = (type, state) => {
    if (!first) return;
    if (type === 'open') {
      const content = contentAt(text, state.position);
      const parent = stack.at(-1);
      const node = { open: state.position, content, role: 'value', at: '', name: false, children: 0, count: 0, scan: content, expect: 'key', lastKey: null };
      if (parent) {
        node.name = parent.name;
        const shape = shapeOf(parent);
        if (content === parent.content && parent.children === 0 && parent.count === 0) {
          // The parent read once more, or its first key: said when it closes.
          node.role = 'pending';
          node.at = parent.at;
        } else if (shape === 'seq' || shape === 'block-seq') {
          if (shape === 'block-seq') emptyItems(parent, content, true);
          node.at = parent.name ? parent.at : `${parent.at}/${parent.count++}`;
        } else if (shape === 'map') {
          const explicit = afterQuestion(text, state.position);
          let key = explicit || parent.expect === 'key';
          if (!key && !between(text, parent.scan, content).includes(':')) key = true;
          if (key && parent.expect === 'value') empty(parent.lastKey.at, parent.lastKey.line, parent.lastKey.pos, parent.name);
          if (key) {
            node.role = 'key';
            node.explicit = explicit;
            node.name = true;
            node.at = parent.at;
          } else node.at = parent.name ? parent.at : parent.lastKey.at;
        } else {
          node.role = 'pending';
          node.at = parent.at;
        }
      }
      // A tag, an anchor or an alias stands before the node's content.
      if (node.role !== 'pending' && /[!&*]/.test(text[content] ?? '')) refuse(node.at, lineOf(content), 'property', content);
      stack.push(node);
      return;
    }
    const node = stack.pop();
    const parent = stack.at(-1);
    if (!node) return;
    if (!parent) first = false;
    const end = state.position;
    const scalar = state.kind === 'scalar' || state.kind === null;
    // A mapping's last key with no value, a block list's last items with none.
    if (!scalar) {
      const shape = shapeOf(node);
      if (shape === 'map' && node.expect === 'value') empty(node.lastKey.at, node.lastKey.line, node.lastKey.pos, node.name);
      if (shape === 'block-seq') emptyItems(node, end, false);
    }
    if (node.role === 'pending') {
      // The parent read once more: what was found in it is the parent's.
      if (!keyAt(text, end)) return;
      // The parent's first key: what was said of the values in it was said of a name.
      node.role = 'key';
      for (let i = found.length - 1; i >= 0; i--) {
        const r = found[i];
        if (r.pos < node.content || r.pos >= end) continue;
        if (r.sentence === 'property') r.at = parent.at;
        else found.splice(i, 1);
      }
      if (parent) parent.shape = 'map';
    }
    const raw = scalar ? text.slice(node.content, Math.max(node.content, end)).trimEnd() : null;
    // A key the reader tried where nothing stands (before `...`, say) is no key.
    if (node.role === 'key' && !node.explicit && raw === '' && end === node.open) return;
    if (parent) {
      parent.children++;
      parent.scan = Math.max(parent.scan, end);
      if (node.role === 'key') {
        const plain = scalar && !/^["'|>]/.test(raw);
        const name = scalar ? (plain ? raw : String(state.result)) : null;
        parent.expect = 'value';
        parent.lastKey = name === null ? { at: parent.at, line: lineOf(node.content), pos: node.content } : { at: `${parent.at}/${escaped(name)}`, line: lineBefore(end), pos: end };
        if (parent.name) parent.lastKey.at = parent.at;
      } else if (shapeOf(parent) === 'map') parent.expect = 'key';
    }
    if (node.role !== 'key' && !node.name && !lines.has(node.at)) lines.set(node.at, raw === '' ? lineBefore(node.open) : lineOf(node.content));
    if (!scalar || /^[!&*]/.test(raw)) return;
    if (node.role === 'key') {
      if (raw === '<<') refuse(parent?.at ?? '', lineOf(node.content), 'property', node.content);
      return;
    }
    if (node.name) return;
    // A file with nothing in it is the reader's and the schema's to refuse.
    if (!parent && raw === '') return;
    const kind = written(raw, /^["'|>]/.test(raw));
    kinds.set(node.at, kind);
    if (kind === 'quotes' || kind === 'digits') refuse(node.at, lineOf(node.content), said(node.at, kind), node.content);
    else if (kind === 'empty') empty(node.at, lineBefore(node.open), node.open, false);
    else if ((kind === 'number' || kind === 'truth') && textOnly(places, node.at)) refuse(node.at, lineOf(node.content), 'text', node.content);
  };
  let doc;
  let error = null;
  try {
    doc = yaml.load(text, { listener });
  } catch (e) {
    error = String(e.message).split('\n')[0];
  }
  const refused = found.map(({ at, line, sentence }) => ({ at, line, sentence }));
  return { doc, error, refused, kinds, lines };
}

/** A refusal of the rule as the check says it: `{field}: {sentence}`, the field as a JSON pointer. */
export const refusalText = (r) => `${r.at || '/'}: ${SENTENCE[r.sentence]}`;
