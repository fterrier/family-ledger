import type { Account } from "../transactions/edit";

/** A line of the account tree: an account, or a parent that is none
 * ("Expenses" over "Expenses:Food"). */
export type TreeRow = {
  /** The full name: "Expenses:Food". */
  path: string;
  /** The last segment: "Food". */
  label: string;
  /** 0 for a root. */
  depth: number;
  account: Account | null;
};

/** Compares account names segment by segment: a parent comes before its
 * children, and its children before a sibling sharing its prefix. */
const bySegments = (a: string, b: string) => {
  const x = a.split(":");
  const y = b.split(":");
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const order = (x[i] ?? "").localeCompare(y[i] ?? "");
    if (order !== 0) return order;
  }
  return x.length - y.length;
};

/** Every account under its parent, the parents that are no account
 * included. */
export function accountTree(accounts: readonly Account[]): TreeRow[] {
  const byName = new Map(accounts.map((a) => [a.account_name, a]));
  const paths = new Set<string>();
  for (const name of byName.keys()) {
    const segments = name.split(":");
    for (let i = 1; i <= segments.length; i++) {
      paths.add(segments.slice(0, i).join(":"));
    }
  }
  return [...paths].sort(bySegments).map((path) => {
    const segments = path.split(":");
    return {
      path,
      label: segments.at(-1) ?? path,
      depth: segments.length - 1,
      account: byName.get(path) ?? null,
    };
  });
}
