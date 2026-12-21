/** Transactions selected for a bulk action, by name. The anchor is the last
 * one toggled: a range extends from it. */
export type Selection = {
  names: ReadonlySet<string>;
  anchor: string | null;
};

export const EMPTY: Selection = { names: new Set(), anchor: null };

export function toggle(selection: Selection, name: string): Selection {
  const names = new Set(selection.names);
  if (!names.delete(name)) names.add(name);
  return { names, anchor: name };
}

/** Adds every transaction from the anchor to `name`, in journal `order`. */
export function extendTo(
  selection: Selection,
  order: readonly string[],
  name: string,
): Selection {
  const from = selection.anchor ? order.indexOf(selection.anchor) : -1;
  const to = order.indexOf(name);
  if (from < 0 || to < 0) {
    return { names: new Set([...selection.names, name]), anchor: name };
  }
  const range = order.slice(Math.min(from, to), Math.max(from, to) + 1);
  return {
    names: new Set([...selection.names, ...range]),
    anchor: selection.anchor,
  };
}

export const selectAll = (order: readonly string[]): Selection => ({
  names: new Set(order),
  anchor: null,
});
