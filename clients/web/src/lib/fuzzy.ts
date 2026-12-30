/** Fuzzy matching for the picker's suggestions: account paths, payees,
 * symbols. */

export type Match = { name: string; positions: number[] };

const isBoundary = (name: string, at: number) =>
  at === 0 || name[at - 1] === ":";

const range = (from: number, to: number) =>
  Array.from({ length: to - from }, (_, i) => from + i);

/** Positions where the word's letters start consecutive parts of the name,
 * in order ("exfo" → EXpenses:FOod), or null. */
function partPrefixes(word: string, lower: string, from: number) {
  const starts = range(from, lower.length).filter((i) => isBoundary(lower, i));
  const go = (w: number, k: number): number[] | null => {
    if (w === word.length) return [];
    for (; k < starts.length; k++) {
      const start = starts[k] ?? 0;
      let n = 0;
      while (w + n < word.length && lower[start + n] === word[w + n]) n++;
      for (; n >= 1; n--) {
        const rest = go(w + n, k + 1);
        if (rest) return [...range(start, start + n), ...rest];
      }
    }
    return null;
  };
  return go(0, 0);
}

/** Where a word matches, the clearest place first (the one highlighted): at
 * the start of a part of the name, across part starts, anywhere as a
 * substring, letter by letter. */
function matchWord(word: string, lower: string, from: number) {
  for (let at = lower.indexOf(word, from); at >= 0;) {
    if (isBoundary(lower, at)) {
      return range(at, at + word.length);
    }
    at = lower.indexOf(word, at + 1);
  }
  const parts = partPrefixes(word, lower, from);
  if (parts) return parts;
  const at = lower.indexOf(word, from);
  if (at >= 0) return range(at, at + word.length);
  const positions: number[] = [];
  for (const char of word) {
    const i = lower.indexOf(char, (positions.at(-1) ?? from - 1) + 1);
    if (i < 0) return null;
    positions.push(i);
  }
  return positions;
}

/** Matches every word of the query, in order. Null when a word doesn't. */
export function fuzzyMatch(query: string, name: string): Match | null {
  const lower = name.toLowerCase();
  const positions: number[] = [];
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const match = matchWord(word, lower, (positions.at(-1) ?? -1) + 1);
    if (!match) return null;
    positions.push(...match);
  }
  return { name, positions };
}

/** The names matching the query, in the order given: typing filters the
 * list, it never reorders it. */
export function rank(query: string, names: readonly string[]): Match[] {
  return names.flatMap((name) => fuzzyMatch(query, name) ?? []);
}
