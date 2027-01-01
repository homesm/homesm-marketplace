// Every refusal of the check carries a code, written first in its sentence
// as `[code]`. Where HomeSM's own Share check refuses the same thing, the
// code is HomeSM's (HomeSM's docs/contracts/marketplace.md, "Sharing from the
// app"); the shared cases in contracts/share-cases/ hold the two checks
// together. What only this check can see (the item's folder, item.json, the
// pull request, its author) has codes of its own, listed in README.md.
//
// Node's built-ins only.

/** A refusal's sentence with its code before it. */
export const coded = (code, message) => `[${code}] ${message}`;

const CODE = /\[([a-z][a-z0-9_]*)\]/;

/** The code of a refusal, or null when it has none. */
export const codeOf = (problem) => CODE.exec(problem)?.[1] ?? null;

/** The codes of a list of refusals, each once, in order. */
export const codesOf = (problems) => [...new Set(problems.map(codeOf).filter(Boolean))].sort();

/** A refusal said of a place (a file, an item's folder): its code stays first. */
export const within = (where, problem) => {
  const m = /^\[([a-z][a-z0-9_]*)\] /.exec(problem);
  return m ? `[${m[1]}] ${where}: ${problem.slice(m[0].length)}` : `${where}: ${problem}`;
};
