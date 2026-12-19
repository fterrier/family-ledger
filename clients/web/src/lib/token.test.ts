import { beforeEach, describe, expect, test, vi } from "vitest";
import { clearToken, getToken, setToken } from "./token";

describe("token storage", () => {
  beforeEach(() => {
    const store = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => store.get(key) ?? null,
      setItem: (key: string, value: string) => store.set(key, value),
      removeItem: (key: string) => store.delete(key),
    });
  });

  test("is empty until a token is set", () => {
    expect(getToken()).toBeNull();
  });

  test("round-trips and clears the token", () => {
    setToken("abc");
    expect(getToken()).toBe("abc");
    clearToken();
    expect(getToken()).toBeNull();
  });
});
