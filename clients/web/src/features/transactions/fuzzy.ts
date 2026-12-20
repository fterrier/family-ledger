/** Fuzzy account matching for the account picker. */

export type Match = { name: string; positions: number[]; score: number };

const LIMIT = 50;
const RECENT_BONUS = 10;

const isBoundary = (name: string, at: number) =>
  at === 0 || name[at - 1] === ":";
const isSegmentEnd = (name: string, at: number) =>
  at === name.length || name[at] === ":";

/** Matches every word of the query, in order: as a substring when it occurs,
 * otherwise letter by letter. Null when a word doesn't match. */
export function fuzzyMatch(query: string, name: string): Match | null {
  const lower = name.toLowerCase();
  const leaf = name.lastIndexOf(":") + 1;
  const positions: number[] = [];
  let score = 0;
  let from = 0;
  for (const word of query.toLowerCase().split(/\s+/).filter(Boolean)) {
    const at = lower.indexOf(word, from);
    if (at >= 0) {
      const end = at + word.length;
      score += 10;
      if (isBoundary(name, at)) score += isSegmentEnd(name, end) ? 20 : 10;
      if (at >= leaf) score += 5;
      for (let i = at; i < end; i++) positions.push(i);
      from = end;
      continue;
    }
    for (const char of word) {
      const i = lower.indexOf(char, from);
      if (i < 0) return null;
      positions.push(i);
      from = i + 1;
    }
  }
  if (query.trim().toLowerCase() === lower) score += 1000;
  return { name, positions, score };
}

/** The accounts matching the query, best first (recently used ones get a
 * bonus); with no query, the recent accounts then the rest alphabetically. */
export function rankAccounts(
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
