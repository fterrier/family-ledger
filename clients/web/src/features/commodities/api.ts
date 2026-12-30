import { api, done, ok, resourceId } from "../../lib/api";
import type { components } from "../../lib/api-schema";
import { type Commodity, useReload } from "../../lib/ledger";

export type CommodityInput = components["schemas"]["CommodityCreate"];

/** Writes commodities: create, update every field the dialog edits (with
 * the etag it was read at), and delete. */
export function useCommodityWrites() {
  const reload = useReload();
  return {
    async saveCommodity(stored: Commodity | null, body: CommodityInput) {
      const saved = ok(
        stored
          ? await api.PATCH("/commodities/{commodity}", {
              params: {
                path: { commodity: resourceId(stored.name) },
                query: { update_mask: "symbol,ticker" },
              },
              body: { ...body, etag: stored.etag },
            })
          : await api.POST("/commodities", { body }),
      );
      reload("commodities");
      return saved;
    },
    async deleteCommodity(stored: Commodity) {
      done(
        await api.DELETE("/commodities/{commodity}", {
          params: {
            path: { commodity: resourceId(stored.name) },
            query: { etag: stored.etag },
          },
        }),
      );
      reload("commodities");
    },
  };
}
