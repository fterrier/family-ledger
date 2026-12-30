import { expect, test } from "vitest";
import { count, countLoaded, money } from "./format";

test("formats amounts from their decimal text, losing no digit", () => {
  expect(money({ amount: "12345678901234.12345678", symbol: "CHF" })).toBe(
    "12,345,678,901,234.12345678 CHF",
  );
  expect(money({ amount: "-1119.82", symbol: "CHF" })).toBe("-1,119.82 CHF");
  expect(money({ amount: "5", symbol: "VTI" })).toBe("5.00 VTI");
});

test("counts in the singular for one", () => {
  expect(count(1, "transaction")).toBe("1 transaction");
  expect(count(3, "account")).toBe("3 accounts");
  expect(count(0, "issue")).toBe("0 issues");
  expect(count(2, "commodity", "commodities")).toBe("2 commodities");
});

test("a count of what is loaded so far says there is more", () => {
  expect(countLoaded(100, true, "price")).toBe("100+ prices");
  expect(countLoaded(1, false, "price")).toBe("1 price");
});
