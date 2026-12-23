import { describe, expect, test } from "vitest";
import { ApiError, errorMessage, listAll, ok, resourceId } from "./api";

describe("ApiError", () => {
  test("reads an AIP-193 error", () => {
    const error = new ApiError({
      error: {
        code: 409,
        status: "ABORTED",
        message: "transactions/1 was modified",
        details: [
          {
            "@type": "type.googleapis.com/google.rpc.ErrorInfo",
            reason: "ETAG_MISMATCH",
            domain: "family-ledger",
            metadata: {},
          },
        ],
      },
    });

    expect(error.message).toBe("transactions/1 was modified");
    expect(error.reason).toBe("ETAG_MISMATCH");
  });

  test.each([["<html>Bad gateway</html>"], [null], [undefined]])(
    "tolerates a body that is not an API error: %s",
    (body) => {
      const error = new ApiError(body);

      expect(error.message).toBe("Unexpected error");
      expect(error.reason).toBeUndefined();
    },
  );
});

describe("errorMessage", () => {
  test("says what the API or a light check refused, not a lost network", () => {
    expect(errorMessage(new ApiError({ error: { message: "Bad" } }))).toBe(
      "Bad",
    );
    expect(errorMessage(new Error("Choose a file to attach."))).toBe(
      "Choose a file to attach.",
    );
    expect(errorMessage(new TypeError("Failed to fetch"))).toBe(
      "Cannot reach the API",
    );
  });
});

describe("ok", () => {
  test("gives the data of a response, or throws its API error", () => {
    expect(ok({ data: { a: 1 } })).toEqual({ a: 1 });
    expect(() =>
      ok({ error: { error: { message: "No such account." } } }),
    ).toThrow("No such account.");
  });
});

describe("resourceId", () => {
  test("is the name after its collection", () => {
    expect(resourceId("accounts/acc-1")).toBe("acc-1");
    expect(resourceId("transactions/txn-2")).toBe("txn-2");
  });
});

describe("listAll", () => {
  test("fetches every page, until one has no next page token", async () => {
    const pages: Record<string, { items: number[]; next: string }> = {
      "": { items: [1, 2], next: "b" },
      b: { items: [3], next: "c" },
      c: { items: [], next: "" },
    };
    const asked: unknown[] = [];

    const items = await listAll((query) => {
      asked.push(query);
      return Promise.resolve(
        pages[query.page_token ?? ""] ?? { items: [], next: "" },
      );
    });

    expect(items).toEqual([1, 2, 3]);
    expect(asked).toEqual([
      { page_size: 100 },
      { page_size: 100, page_token: "b" },
      { page_size: 100, page_token: "c" },
    ]);
  });
});
