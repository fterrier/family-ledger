/* The ledger's resources that several pages use, and how they load. */
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api, listAll, ok } from "./api";
import type { components } from "./api-schema";

export type Account = components["schemas"]["AccountResource"];
export type Commodity = components["schemas"]["CommodityResource"];
export type DoctorIssue = components["schemas"]["DoctorIssue"];

/** The account named, or what is wrong: the light check before the
 * server's. */
export function findAccount(
  accounts: readonly Account[],
  name: string,
): Account | Error {
  const trimmed = name.trim();
  return (
    accounts.find((a) => a.account_name === trimmed) ??
    new Error(`No account "${trimmed}".`)
  );
}

/** A whole collection, loaded once per session and reloaded after the
 * writes that change it (see useReload). */
export function useCollection<T>(
  key: string,
  page: Parameters<typeof listAll<T>>[0],
) {
  return useQuery({
    queryKey: [key],
    staleTime: Infinity,
    queryFn: () => listAll(page),
  });
}

export const useAccounts = () =>
  useCollection("accounts", async (query) => {
    const data = ok(await api.GET("/accounts", { params: { query } }));
    return { items: data.accounts, next: data.next_page_token };
  });

export const useCommodities = () =>
  useCollection("commodities", async (query) => {
    const data = ok(await api.GET("/commodities", { params: { query } }));
    return { items: data.commodities, next: data.next_page_token };
  });

/** Doctor issues by target resource name. Runs in the background; reloaded
 * after every write, never blocking an edit. */
export function useDoctorIssues() {
  return useQuery({
    queryKey: ["doctor"],
    staleTime: Infinity,
    queryFn: async () => {
      const data = ok(await api.POST("/ledger:doctor", { body: {} }));
      const byTarget = new Map<string, DoctorIssue[]>();
      for (const issue of data.issues ?? []) {
        if (!issue.target) continue;
        byTarget.set(issue.target, [
          ...(byTarget.get(issue.target) ?? []),
          issue,
        ]);
      }
      return byTarget;
    },
  });
}

/** Reloads collections after a write, and the doctor's issues with them. */
export function useReload() {
  const queryClient = useQueryClient();
  return (...keys: string[]) => {
    for (const key of [...keys, "doctor"]) {
      void queryClient.invalidateQueries({ queryKey: [key] });
    }
  };
}
