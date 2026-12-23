/** Preferences of this browser, like the API token (`token.ts`). */
const CURRENCY = "family-ledger.default-currency";

/** The currency new entries start in, if one was chosen. */
export const getDefaultCurrency = (): string | null =>
  localStorage.getItem(CURRENCY);

/** Chooses the currency of new entries; null forgets it. */
export const setDefaultCurrency = (symbol: string | null): void => {
  if (symbol) localStorage.setItem(CURRENCY, symbol);
  else localStorage.removeItem(CURRENCY);
};
