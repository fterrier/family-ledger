import { api, done, ok, resourceId } from "../../lib/api";
import type { components } from "../../lib/api-schema";
import { useWritten } from "../../lib/kept";
import type { Commodity } from "../../lib/ledger";

export type CommodityInput = components["schemas"]["CommodityCreate"];

/** Writes commodities: create, update every field the dialog edits (with
 * the etag it was read at), and delete. */
export function useCommodityWrites() {
  const written = useWritten();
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
      written.saved("commodities", saved);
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
      written.deleted("commodities", stored.name);
    },
  };
}
