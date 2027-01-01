// What a community item's texts may not be: its id, its name, its summary, its
// author's name, and the maker, model and title of its descriptions, the
// name and description of its recipe, or the name and summary of its card or
// its page
// (REVIEWING.md, "The two labels").
//
// - None holds one of the reserved words (lib/policy.mjs): official, homesm,
//   verified, tested, certified.
//   In a text a person reads as words (a name, a summary, a maker) a word is
//   looked for as a word: the text is split at spaces and at punctuation,
//   and a piece that is one of the words is refused; the name of the
//   project, homesm, is refused anywhere inside a piece of text
//   that has no space in it, so that "Home-SM", "home.sm" and "HomeSMplug"
//   are found, and "Smart home smoke detector" is not.
//   In an id's first half and in the name a label shows, which are one word
//   each, a word is refused wherever its letters stand, with spaces, dots,
//   hyphens and underscores taken out.
//   Before either comparison a letter that reads as another is taken as
//   that other: l, I, 1 and | as one letter, 0 as o, and rn as m; so
//   "0fficial", "H0meSM" and "horne-sm" are found too.
// - None holds a letter that can pass for another: every letter is one of
//   ASCII, or a Latin letter with a mark that has a plain form (é, ü, š); a
//   Cyrillic or Greek letter that looks like a Latin one, a dotless or
//   barred letter (ı, ł, ĸ), a full-width form and a mathematical letter are
//   refused.
// - None holds a control character or a character that changes the direction
//   or the joining of what is read (U+200B to U+200F, U+202A to U+202E,
//   U+2060 to U+206F, U+FEFF and the like), or half of a character
//   (U+D800 to U+DFFF), which no home can read.
//
// HomeSM holds the name a label shows to rules of its own, stricter than
// these (ASCII only), and passes over the brand of a community description
// that reads as one of the words (crates/homesm-lists, is_label_name and
// reads_as_reserved); these are the first line, not the only one.
//
// Node's built-ins only.

import { coded } from './codes.mjs';
import { JOINED_WORDS, RESERVED_WORDS } from './policy.mjs';

/** A GitHub login: letters, digits and single hyphens inside, 1 to 39 characters. */
export const LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}$/;
/** The login of any account that opens a pull request: a person's, or a GitHub app's, which ends in [bot]. */
export const ACCOUNT_LOGIN = /^[A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38}(\[bot\])?$/;

/** Control characters, characters that hide or that change direction or joining, and halves of a character, as ranges of code points. */
const HIDDEN = [
  [0x0000, 0x001f],
  [0x007f, 0x009f],
  [0x00ad, 0x00ad],
  [0x061c, 0x061c],
  [0x115f, 0x1160],
  [0x17b4, 0x17b5],
  [0x180b, 0x180f],
  [0x200b, 0x200f],
  [0x2028, 0x202f],
  [0x2060, 0x206f],
  [0x3164, 0x3164],
  [0xd800, 0xdfff],
  [0xfe00, 0xfe0f],
  [0xfeff, 0xfeff],
  [0xffa0, 0xffa0],
  [0xfff9, 0xfffb],
  [0x1d173, 0x1d17a],
  [0xe0000, 0xe0fff],
];
export const isHidden = (text) => [...text].some((ch) => HIDDEN.some(([from, to]) => ch.codePointAt(0) >= from && ch.codePointAt(0) <= to));

/** What reads as a small L: i, 1, |, and the dotless i and the barred l (U+0131, U+0142), which a text may not hold but which are folded all the same. */
const READS_AS_L = new RegExp(`[i1|${String.fromCodePoint(0x131, 0x142)}]`, 'g');
/** A text in lower case and without marks, with every letter that reads as another taken as that other. */
const folded = (text) =>
  text
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(READS_AS_L, 'l')
    .replace(/0/g, 'o')
    .replace(/rn/g, 'm');
const FOLDED_WORDS = RESERVED_WORDS.map((word) => [word, folded(word)]);

/**
 * The reserved word a text of one word holds anywhere in it, or null: for an
 * id's first half and the name a label shows. Spaces, dots, hyphens and
 * underscores are taken out first.
 */
export function reservedWord(text) {
  const plain = folded(text.replace(/[\s._\-]/g, ''));
  return FOLDED_WORDS.find(([, word]) => plain.includes(word))?.[0] ?? null;
}

/**
 * The reserved word a text of several words holds, with the piece of the text
 * that reads as it: `{ word, piece }`, or null. A word is refused as a whole
 * word; the project's two names also inside a piece that has no space in it.
 */
export function reservedInText(text) {
  for (const token of text.split(/\s+/).filter(Boolean)) {
    const whole = folded(token);
    for (const piece of whole.split(/[^a-z0-9]+/).filter(Boolean)) {
      const hit = FOLDED_WORDS.find(([, word]) => piece === word);
      if (hit) return { word: hit[0], piece: token };
    }
    const joined = whole.replace(/[^a-z0-9]+/g, '');
    const hit = FOLDED_WORDS.find(([name, word]) => JOINED_WORDS.includes(name) && joined.includes(word));
    if (hit) return { word: hit[0], piece: token };
  }
  return null;
}

/** Combining marks, which change the letter before them, as ranges of code points. */
const COMBINING = [
  [0x0300, 0x036f],
  [0x1ab0, 0x1aff],
  [0x1dc0, 0x1dff],
  [0x20d0, 0x20ff],
  [0xfe20, 0xfe2f],
];
const inRanges = (ch, ranges) => ranges.some(([from, to]) => ch.codePointAt(0) >= from && ch.codePointAt(0) <= to);
/** The Latin letters with a mark a text may hold: U+00C0 to U+024F, less ×, ÷, ı, ĸ, Ł and ł. */
const isMarkedLatin = (ch) => {
  const c = ch.codePointAt(0);
  return c >= 0xc0 && c <= 0x24f && ![0xd7, 0xf7, 0x131, 0x138, 0x141, 0x142].includes(c);
};

/**
 * Why a text has a character that can pass for another or hide, or null:
 * a control character, one that hides or changes the direction or the
 * joining of what is read, a combining mark, or a letter or digit outside
 * ASCII that is not one of the Latin letters U+00C0 to U+024F (less ×, ÷, ı,
 * ĸ, Ł and ł). HomeSM's Share check holds a text to the same rule.
 */
export function lookalikeProblem(text) {
  if (isHidden(text)) return 'holds a control character, or one that hides or changes the direction of what is read';
  for (const ch of text) {
    if (ch.codePointAt(0) < 0x80) continue;
    const hex = `U+${ch.codePointAt(0).toString(16).toUpperCase().padStart(4, '0')}`;
    if (inRanges(ch, COMBINING)) return `holds the combining mark ${hex}, which changes the letter before it`;
    if (/^[\p{Alphabetic}\p{N}]$/u.test(ch) && !isMarkedLatin(ch)) {
      return `holds the letter or digit ${JSON.stringify(ch)} (${hex}), which is not a Latin letter of U+00C0 to U+024F and can pass for another`;
    }
  }
  return null;
}

/**
 * What is wrong with a text of a community item, as a list: `what` names the
 * text ("the name", "the summary"). The problem quotes the piece of the text
 * that was found, since the word may not stand in it letter for letter.
 */
export function communityTextProblems(what, text) {
  const problems = [];
  const held = reservedInText(text);
  if (held) {
    const reads = held.piece.toLowerCase() === held.word ? '' : `, which reads as "${held.word}"`;
    problems.push(coded('reserved_word', `${what} holds ${JSON.stringify(held.piece)}${reads}: no text of a community item holds that word, which could pass for the project's own or for a promise of testing`));
  }
  const lookalike = lookalikeProblem(text);
  if (lookalike) problems.push(coded('lookalike', `${what} ${lookalike}`));
  return problems;
}

/**
 * Whether a label of HomeSM would show `name`: 1 to 40 characters, each a
 * letter or digit of ASCII, a space, a dot, a hyphen or an underscore, the
 * first a letter or digit, and no reserved word in it (HomeSM's
 * crates/homesm-lists, is_label_name).
 */
export const isLabelName = (name) => typeof name === 'string' && /^[A-Za-z0-9][A-Za-z0-9 ._-]{0,39}$/.test(name) && reservedWord(name) === null;
