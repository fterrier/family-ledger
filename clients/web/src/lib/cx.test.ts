import { describe, expect, test } from "vitest";
import { cx } from "./cx";

describe("cx", () => {
  test("joins the class names given, skipping the missing and the false", () => {
    expect(cx("ghost", undefined, false, "reveal", null, "")).toBe(
      "ghost reveal",
    );
  });
});
