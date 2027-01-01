// The pattern subset of HomeSM's module for described devices
// (crates/homesm-described/src/pattern.rs in the main project), as far as
// the check needs it: whether a pattern is one the module reads, how many
// instructions it compiles to, whether it is anchored as a whole, and the
// fixed characters each alternative begins with. HomeSM refuses a
// description whose pattern is outside the subset when it reads it; this
// check refuses it first, so that both give the same verdict (the shared
// cases hold them to it).
//
// Supported: literals; `.`; classes `[a-z_-]` and `[^...]`; `\d \w \s` and
// `\D \W \S`; escaped characters; groups `( )` and `(?: )`; `|`; `* + ?`
// and `{n}`, `{n,}`, `{n,m}` (up to 100); anchors `^` and `$`.
//
// Node's built-ins only.

/** The largest count in `{n,m}`. */
const MAX_REPEAT = 100;
/** How deeply groups may nest. */
const MAX_DEPTH = 16;
/** The longest compiled pattern, in instructions. */
export const MAX_PROGRAM = 2000;
/** The longest compiled pattern over what a device announces on the network (an mDNS entry's name or TXT value). */
export const MDNS_PROGRAM = 200;

const isAlnum = (c) => /^[A-Za-z0-9]$/.test(c);
const CLASS_ESCAPES = new Set(['d', 'D', 'w', 'W', 's', 'S']);

function escapedChar(c) {
  if (['n', 't', 'r', 'f', 'v'].includes(c)) return c;
  if (isAlnum(c)) throw new Error(`\\${c} is not supported`);
  return c;
}

/** Parses a pattern: its alternatives at the top, each a list of nodes. Throws the reason when it is outside the subset. */
export function parsePattern(src) {
  const s = [...src];
  let i = 0;
  const peek = () => s[i];
  const next = () => {
    if (i >= s.length) throw new Error('the pattern ends too early');
    return s[i++];
  };
  const counts = () => {
    const start = i;
    i += 1;
    const number = () => {
      const from = i;
      while (i < s.length && /^[0-9]$/.test(s[i])) i += 1;
      if (i === from || i - from > 4) return null;
      return Number(s.slice(from, i).join(''));
    };
    const parsed = (() => {
      const min = number();
      if (min === null || peek() === undefined) return null;
      if (peek() === '}') {
        i += 1;
        return [min, min];
      }
      if (peek() !== ',') return null;
      i += 1;
      if (peek() === undefined) return null;
      if (peek() === '}') {
        i += 1;
        return [min, null];
      }
      const max = number();
      if (max === null || peek() !== '}') return null;
      i += 1;
      return [min, max];
    })();
    if (parsed === null) i = start;
    return parsed;
  };
  const cls = () => {
    if (peek() === '^') i += 1;
    let first = true;
    for (;;) {
      const c = next();
      if (c === ']' && !first) break;
      first = false;
      let lo;
      if (c === '\\') {
        const e = next();
        if (CLASS_ESCAPES.has(e)) {
          if (e === e.toUpperCase()) throw new Error('\\D, \\W and \\S are not supported inside [ ]');
          continue;
        }
        lo = escapedChar(e);
      } else {
        lo = c;
      }
      if (peek() === '-' && s[i + 1] !== undefined && s[i + 1] !== ']') {
        i += 1;
        let hi = next();
        if (hi === '\\') hi = escapedChar(next());
        if (hi.codePointAt(0) < lo.codePointAt(0)) throw new Error(`the range ${lo}-${hi} is reversed`);
      }
    }
    return { t: 'class' };
  };
  const atom = (depth) => {
    const c = next();
    switch (c) {
      case '(': {
        if (depth >= MAX_DEPTH) throw new Error('groups nest too deeply');
        if (peek() === '?') {
          i += 1;
          if (next() !== ':') throw new Error('only (?: ) groups are supported');
        }
        const alts = alternatives(depth + 1);
        if (next() !== ')') throw new Error('a group is not closed');
        return { t: 'group', alts };
      }
      case '[':
        return cls();
      case '.':
        return { t: 'any' };
      case '^':
        return { t: 'bol' };
      case '$':
        return { t: 'eol' };
      case '\\': {
        const e = next();
        if (CLASS_ESCAPES.has(e)) return { t: 'class' };
        return { t: 'char', c: escapedChar(e) };
      }
      case '*':
      case '+':
      case '?':
        throw new Error(`'${c}' has nothing to repeat`);
      default:
        return { t: 'char', c };
    }
  };
  const quantifier = (node) => {
    let range;
    const c = peek();
    if (c === '*') {
      i += 1;
      range = [0, null];
    } else if (c === '+') {
      i += 1;
      range = [1, null];
    } else if (c === '?') {
      i += 1;
      range = [0, 1];
    } else if (c === '{') {
      range = counts();
      if (range === null) return node;
    } else {
      return node;
    }
    // A lazy quantifier matches the same texts.
    if (peek() === '?') i += 1;
    const [min, max] = range;
    if (min > MAX_REPEAT || (max !== null && (max > MAX_REPEAT || max < min))) {
      throw new Error(`a count must be at most ${MAX_REPEAT}, and min at most max`);
    }
    if (node.t === 'bol' || node.t === 'eol') throw new Error('an anchor cannot be repeated');
    return { t: 'rep', node, min, max };
  };
  const sequence = (depth) => {
    const seq = [];
    while (i < s.length && peek() !== '|' && peek() !== ')') seq.push(quantifier(atom(depth)));
    return seq;
  };
  const alternatives = (depth) => {
    const alts = [sequence(depth)];
    while (peek() === '|') {
      i += 1;
      alts.push(sequence(depth));
    }
    return alts;
  };
  const alts = alternatives(0);
  if (i < s.length) throw new Error(`unexpected '${s[i]}' at ${i}`);
  return alts;
}

const nodeSize = (n) => {
  switch (n.t) {
    case 'group':
      return altsSize(n.alts);
    case 'rep': {
      const inner = nodeSize(n.node);
      return n.min * inner + (n.max === null ? inner + 2 : (n.max - n.min) * (inner + 1));
    }
    default:
      return 1;
  }
};
const altsSize = (alts) => alts.reduce((sum, seq) => sum + seq.reduce((a, n) => a + nodeSize(n), 0), 0) + 2 * (alts.length - 1);

/** How many instructions a parsed pattern compiles to, as the module compiles it. */
export const programSize = (alts) => altsSize(alts) + 1;

/** Whether each alternative at the top begins with `^` and ends with `$`. */
export const anchored = (alts) => alts.every((seq) => seq[0]?.t === 'bol' && seq[seq.length - 1]?.t === 'eol');

/** The fixed characters each alternative at the top begins with after `^`. */
export const fixedStarts = (alts) =>
  alts.map((seq) => {
    let out = '';
    for (const [k, n] of seq.entries()) {
      if (n.t === 'bol' && k === 0) continue;
      if (n.t !== 'char') break;
      out += n.c;
    }
    return out;
  });

/**
 * A pattern over what a device announces, as the module reads one: within
 * the subset, anchored as a whole, at most MDNS_PROGRAM instructions.
 * Returns `{ problem }` or `{ starts }`, the fixed start of each alternative.
 */
export function announcedPattern(src) {
  let alts;
  try {
    alts = parsePattern(src);
  } catch (e) {
    return { problem: e.message };
  }
  if (!anchored(alts)) return { problem: 'each alternative must be written anchored, ^...$' };
  if (programSize(alts) > MDNS_PROGRAM) return { problem: 'the pattern is too long' };
  return { starts: fixedStarts(alts) };
}
