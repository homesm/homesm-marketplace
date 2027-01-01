// The two forms of this repository, as GitHub writes a filled-in form into
// the issue's text, and as people change that text afterwards:
//
//   ### File name                    ### Repository
//
//   shelly.plug_s.device.yaml        https://github.com/octo-cat/desk-plug
//
//   ### Text of the file             ### Licence
//
//   ```text                          - [X] I may share this app …
//   format: 1
//   …
//   ```
//
//   ### Licence
//
//   - [X] I may share this …
//
// The text is data: it is cut out between the headings and never run,
// formatted or put into a command. The file's text can hold headings and
// fences of its own, so it reaches from its heading to the last heading of
// the licence.
//
// Node's built-ins only.

/** The headings, which are the labels of .github/ISSUE_TEMPLATE/share.yml and app.yml. */
export const LABELS = { file: 'File name', text: 'Text of the file', repository: 'Repository', licence: 'Licence' };
/** What GitHub writes for a field that was left empty. */
const EMPTY = '_No response_';

const heading = (label) => `### ${label}`;
/** Where the line `label` is a heading of `lines`, from `from` on: the first or the last one, or -1. */
const find = (lines, label, from = 0) => lines.findIndex((line, i) => i >= from && line.trimEnd() === heading(label));
const findLast = (lines, label) => lines.findLastIndex((line) => line.trimEnd() === heading(label));

const filled = (lines) => {
  const text = lines.join('\n').trim();
  return text === EMPTY ? '' : text;
};

/** The text inside the outer fence GitHub puts around the file's text, or the text as it is when the fence is gone. */
function unfenced(lines) {
  let from = 0;
  let to = lines.length;
  while (from < to && lines[from].trim() === '') from++;
  while (to > from && lines[to - 1].trim() === '') to--;
  const fence = /^(`{3,}|~{3,})[a-z]*\s*$/.exec(lines[from] ?? '')?.[1];
  if (fence && to - from >= 2 && lines[to - 1].trimEnd() === fence) return lines.slice(from + 1, to - 1);
  const inner = lines.slice(from, to);
  return inner.length === 1 && inner[0].trim() === EMPTY ? [] : inner;
}

/**
 * Reads an issue's text. Returns `{ kind: 'share', file, text, licence }`,
 * `{ kind: 'app', repository, licence }`, or null when the text is not one of
 * the two forms: someone's question or report, which the robot leaves alone.
 * `text` ends with one line feed, or is empty; `licence` says whether the box
 * is ticked.
 */
export function readForm(body) {
  if (typeof body !== 'string') return null;
  const lines = body.replace(/\r\n?/g, '\n').split('\n');
  const licenceAt = findLast(lines, LABELS.licence);
  if (licenceAt === -1) return null;
  const licence = lines.slice(licenceAt + 1).some((line) => /^\s*[-*] \[[xX]\] /.test(line));
  const fileAt = find(lines, LABELS.file);
  const textAt = fileAt === -1 ? -1 : find(lines, LABELS.text, fileAt);
  if (textAt !== -1 && textAt < licenceAt) {
    const inner = unfenced(lines.slice(textAt + 1, licenceAt)).join('\n').replace(/\n+$/, '');
    return { kind: 'share', file: filled(lines.slice(fileAt + 1, textAt)), text: inner.trim() === '' ? '' : `${inner}\n`, licence };
  }
  const repositoryAt = find(lines, LABELS.repository);
  if (repositoryAt !== -1 && repositoryAt < licenceAt) return { kind: 'app', repository: filled(lines.slice(repositoryAt + 1, licenceAt)), licence };
  return null;
}
