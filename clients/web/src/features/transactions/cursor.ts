import type { Row } from "./rows";

export type Field = "payee" | "narration" | "account" | "amount";
/** 0: the description column (payee, account); 1: the next one (narration,
 * amount). */
export type Column = 0 | 1;
export type Cursor = { key: string; column: Column } | null;
export type Move = "up" | "down" | "left" | "right" | "next" | "prev";

const FIELDS: Partial<Record<Row["kind"], [Field, Field]>> = {
  transaction: ["payee", "narration"],
  posting: ["account", "narration"],
  balance: ["account", "amount"],
  // One cell: the file and its account.
  attachment: ["account", "account"],
};

/** The field a cursor at this column is on, if any. An unassigned posting
 * has only its account: the server refills it, so it keeps no narration. */
export const fieldAt = (row: Row | undefined, column: Column): Field | null => {
  if (row?.kind === "posting" && !row.posting.account) return "account";
  return (row && FIELDS[row.kind]?.[column]) ?? null;
};

/** The column a field of this row is in. */
export const columnOf = (row: Row, field: Field): Column =>
  fieldAt(row, 0) === field ? 0 : 1;

const navigable = (row: Row | undefined) => fieldAt(row, 0) !== null;

/** Moves the keyboard cursor; split lines are skipped, and the cursor stops
 * at the ends. */
export function moveCursor(rows: Row[], cursor: Cursor, move: Move): Cursor {
  const index = cursor ? rows.findIndex((r) => r.key === cursor.key) : -1;
  const first = rows.find(navigable);
  if (index < 0 || !cursor) return first ? { key: first.key, column: 0 } : null;

  const step = (direction: 1 | -1) => {
    for (let i = index + direction; i >= 0 && i < rows.length; i += direction) {
      const row = rows[i];
      if (row && navigable(row)) return row;
    }
    return undefined;
  };
  switch (move) {
    case "up":
    case "down": {
      const row = step(move === "down" ? 1 : -1);
      return row ? { key: row.key, column: cursor.column } : cursor;
    }
    case "left":
      return { key: cursor.key, column: 0 };
    case "right":
      return { key: cursor.key, column: 1 };
    case "next": {
      if (cursor.column === 0) return { key: cursor.key, column: 1 };
      const row = step(1);
      return row ? { key: row.key, column: 0 } : cursor;
    }
    case "prev": {
      if (cursor.column === 1) return { key: cursor.key, column: 0 };
      const row = step(-1);
      return row ? { key: row.key, column: 1 } : cursor;
    }
  }
}

/** The first row after the cursor matching `predicate`, wrapping around. */
export function findNext(
  rows: Row[],
  cursor: Cursor,
  predicate: (row: Row) => boolean,
): Cursor {
  const start = cursor ? rows.findIndex((r) => r.key === cursor.key) : -1;
  for (let offset = 1; offset <= rows.length; offset++) {
    const row = rows[(start + offset + rows.length) % rows.length];
    if (row && navigable(row) && predicate(row)) {
      return { key: row.key, column: 0 };
    }
  }
  return null;
}
