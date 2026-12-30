import { expect, test } from "vitest";
import { money } from "./format";

test("formats amounts from their decimal text, losing no digit", () => {
  expect(money({ amount: "12345678901234.12345678", symbol: "CHF" })).toBe(
    "12,345,678,901,234.12345678 CHF",
  );
  expect(money({ amount: "-1119.82", symbol: "CHF" })).toBe("-1,119.82 CHF");
  expect(money({ amount: "5", symbol: "VTI" })).toBe("5.00 VTI");
});
