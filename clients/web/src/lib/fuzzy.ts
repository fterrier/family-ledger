/** Fuzzy matching for the picker's suggestions: account paths, payees,
 * symbols. */

export type Match = { name: string; positions: number[]; score: number };

const LIMIT = 50;
const RECENT_BONUS = 10;

const isBoundary = (name: string, at: number) =>
  at === 0 || name[at - 1] === ":";
const isSegmentEnd = (name: string, at: number) =>
  at === name.length || name[at] === ":";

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

/** Where a word matches, best kind first: at the start of a part of the
 * name, across part starts, anywhere as a substring, letter by letter. */
function matchWord(word: string, lower: string, from: number) {
  for (let at = lower.indexOf(word, from); at >= 0;) {
    if (isBoundary(lower, at)) {
      const end = at + word.length;
      return {
        positions: range(at, end),
        score: isSegmentEnd(lower, end) ? 40 : 30,
      };
    }
    at = lower.indexOf(word, at + 1);
  }
  const parts = partPrefixes(word, lower, from);
  if (parts) return { positions: parts, score: 25 };
  const at = lower.indexOf(word, from);
  if (at >= 0) return { positions: range(at, at + word.length), score: 10 };
  const positions: number[] = [];
  for (const char of word) {
    const i = lower.indexOf(char, (positions.at(-1) ?? from - 1) + 1);
    if (i < 0) return null;
    positions.push(i);
  }
  return { positions, score: 0 };
}

/** Matches every word of the query, in order. Null when a word doesn't. */
export function fuzzyMatch(query: string, name: string): Match | null {
  const lower = name.toLowerCase();
  const leaf = name.lastIndexOf(":") + 1;
  const positions: number[] = [];
  let score = 0;
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const match = matchWord(word, lower, (positions.at(-1) ?? -1) + 1);
    if (!match) return null;
    positions.push(...match.positions);
    score += match.score + ((match.positions[0] ?? 0) >= leaf ? 5 : 0);
  }
  if (query.trim().toLowerCase() === lower) score += 1000;
  return { name, positions, score };
}

/** The names matching the query, best first (recently used ones get a
 * bonus); with no query, the recent accounts then the rest alphabetically. */
export function rank(
  query: string,
  accounts: readonly string[],
  recent: readonly string[] = [],
): Match[] {
  if (!query.trim()) {
    const rest = accounts.filter((a) => !recent.includes(a)).sort();
    return [...recent.filter((a) => accounts.includes(a)), ...rest]
      .slice(0, LIMIT)
      .map((name) => ({ name, positions: [], score: 0 }));
  }
  const matches: Match[] = [];
  for (const name of accounts) {
    const match = fuzzyMatch(query, name);
    if (match) {
      if (recent.includes(name)) match.score += RECENT_BONUS;
      matches.push(match);
    }
  }
  return matches
    .sort(
      (a, b) =>
        b.score - a.score ||
        a.name.length - b.name.length ||
        a.name.localeCompare(b.name),
    )
    .slice(0, LIMIT);
}
