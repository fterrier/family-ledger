import { describe, expect, test } from "vitest";
import { ApiError } from "./api";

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
