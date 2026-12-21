import { describe, expect, test } from "vitest";
import { EMPTY, extendTo, selectAll, toggle } from "./selection";

const ORDER = ["t/1", "t/2", "t/3", "t/4", "t/5"];
const names = (s: { names: ReadonlySet<string> }) => [...s.names].sort();

describe("selection", () => {
  test("toggle selects a transaction, then deselects it", () => {
    const once = toggle(EMPTY, "t/2");
    expect(names(once)).toEqual(["t/2"]);
    expect(once.anchor).toBe("t/2");

    expect(names(toggle(once, "t/2"))).toEqual([]);
  });

  test("extendTo adds every transaction between the anchor and the target", () => {
    const extended = extendTo(toggle(EMPTY, "t/2"), ORDER, "t/4");
    expect(names(extended)).toEqual(["t/2", "t/3", "t/4"]);
    expect(extended.anchor).toBe("t/2");

    // Upwards too, keeping what was selected.
    const both = extendTo(toggle(extended, "t/5"), ORDER, "t/4");
    expect(names(both)).toEqual(["t/2", "t/3", "t/4", "t/5"]);
  });

  test("extendTo without an anchor selects just the target", () => {
    const selected = extendTo(EMPTY, ORDER, "t/3");
    expect(names(selected)).toEqual(["t/3"]);
    expect(selected.anchor).toBe("t/3");
  });

  test("selectAll selects every transaction given", () => {
    expect(names(selectAll(ORDER))).toEqual(ORDER);
  });
});
