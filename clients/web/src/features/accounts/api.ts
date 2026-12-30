import { api, ok, resourceId } from "../../lib/api";
import type { components } from "../../lib/api-schema";
import { type Account, useReload } from "../../lib/ledger";

export type AccountInput = components["schemas"]["AccountCreate"];

/** Writes accounts: create, or update every field the dialog edits, with
 * the etag it was read at (accounts are closed, never deleted). */
export function useAccountWrites() {
  const reload = useReload();
  return {
    /** Transactions show account names, so they reload too. */
    async saveAccount(stored: Account | null, body: AccountInput) {
      const saved = ok(
        stored
          ? await api.PATCH("/accounts/{account}", {
              params: {
                path: { account: resourceId(stored.name) },
                query: {
                  update_mask:
                    "account_name,effective_start_date,effective_end_date",
                },
              },
              body: { ...body, etag: stored.etag },
            })
          : await api.POST("/accounts", { body }),
      );
      reload("accounts", "transactions");
      return saved;
    },
  };
}
