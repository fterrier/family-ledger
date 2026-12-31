import { useInfiniteQuery } from "@tanstack/react-query";
import { api, done, ok, resourceId } from "../../lib/api";
import type { components } from "../../lib/api-schema";
import { useWritten } from "../../lib/kept";

export type Price = components["schemas"]["PriceResource"];
export type PriceInput = components["schemas"]["PriceCreate"];

/** The page's filters, as kept in the URL. */
export const PRICE_FILTER_KEYS = ["commodity", "from_date", "to_date"] as const;
export type PriceFilters = Partial<
  Record<(typeof PRICE_FILTER_KEYS)[number], string>
>;

const quote = (value: string) => `"${value.replace(/["\\]/g, "\\$&")}"`;

/** Maps the filters onto the API's `filter`, newest first. */
function toListQuery({ commodity, from_date, to_date }: PriceFilters) {
  const terms: string[] = [];
  if (commodity) terms.push(`base_symbol = ${quote(commodity)}`);
  if (from_date) terms.push(`price_date >= ${quote(from_date)}`);
  if (to_date) terms.push(`price_date <= ${quote(to_date)}`);
  return {
    ...(terms.length > 0 && { filter: terms.join(" AND ") }),
    order_by: "price_date desc",
  };
}

/** The prices matching the filters, a page (100) at a time. */
export function usePricePages(filters: PriceFilters) {
  const query = toListQuery(filters);
  return useInfiniteQuery({
    queryKey: ["prices", query],
    initialPageParam: undefined as string | undefined,
    queryFn: async ({ pageParam, signal }) => {
      const data = ok(
        await api.GET("/prices", {
          params: {
            query: {
              ...query,
              page_size: 100,
              ...(pageParam && { page_token: pageParam }),
            },
          },
          signal,
        }),
      );
      return {
        prices: data.prices,
        next: data.next_page_token || null, // "" is the last page
      };
    },
    getNextPageParam: (last) => last.next ?? undefined,
    placeholderData: (previous) => previous,
  });
}

/** Writes prices: create, update every field the dialog edits (with the
 * etag it was read at), and delete. */
export function usePriceWrites() {
  const written = useWritten();
  return {
    async savePrice(stored: Price | null, body: PriceInput) {
      const saved = ok(
        stored
          ? await api.PATCH("/prices/{price}", {
              params: {
                path: { price: resourceId(stored.name) },
                query: { update_mask: "price_date,base_symbol,quote" },
              },
              body: { ...body, etag: stored.etag },
            })
          : await api.POST("/prices", { body }),
      );
      written.saved("prices", saved);
      return saved;
    },
    async deletePrice(stored: Price) {
      done(
        await api.DELETE("/prices/{price}", {
          params: {
            path: { price: resourceId(stored.name) },
            query: { etag: stored.etag },
          },
        }),
      );
      written.deleted("prices", stored.name);
    },
  };
}
