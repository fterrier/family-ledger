import type { components } from "../../lib/api-schema";

type Account = components["schemas"]["AccountResource"];

/** In-memory stand-in for the ledger behind the API, reset before each test. */
export const ledger = {
  accounts: [] as Account[],
};

export function resetLedger(): void {
  ledger.accounts = [];
}
