import type { components } from "../../lib/api-schema";
import { ledger } from "./ledger";

type Transaction = components["schemas"]["TransactionResource"];
type Posting = components["schemas"]["PostingPayload"];
type Price = components["schemas"]["PriceResource"];
type Test<T> = (item: T) => boolean;

/** The subset of the API's AIP-160 transaction filter that the fake ledger
 * understands. Anything else throws, so a client sending an unexpected
 * filter fails loudly in tests. */
export function transactionFilter(filter: string | null): Test<Transaction> {
  const tests = splitAnd(filter ?? "").map(term);
  return (t) => tests.every((test) => test(t));
}

/** Splits on top-level ` AND `, outside quotes and parentheses. */
function splitAnd(text: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let quoted = false;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === "\\") i++;
    else if (c === '"') quoted = !quoted;
    else if (!quoted && c === "(") depth++;
    else if (!quoted && c === ")") depth--;
    else if (!quoted && depth === 0 && text.startsWith(" AND ", i)) {
      parts.push(text.slice(start, i));
      start = i + 5;
    }
  }
  parts.push(text.slice(start));
  return parts.map((p) => p.trim()).filter(Boolean);
}

const VALUE = String.raw`"((?:[^"\\]|\\.)*)"`;
const unquote = (s: string) => s.replace(/\\(.)/g, "$1");

function term(text: string): Test<Transaction> {
  if (text === "has_unassigned_postings()") {
    return (t) => t.postings.some((p) => !p.account);
  }
  if (text === "in_last_import()") {
    const latest = ledger.transactions
      .map((t) => t.import_metadata?.import_timestamp ?? "")
      .reduce((a, b) => (a > b ? a : b), "");
    return (t) =>
      latest !== "" && t.import_metadata?.import_timestamp === latest;
  }
  let m = new RegExp(`^transaction_date (>=|<=|=) ${VALUE}$`).exec(text);
  if (m) {
    const [, op, value = ""] = m;
    return (t) =>
      op === ">="
        ? t.transaction_date >= value
        : op === "<="
          ? t.transaction_date <= value
          : t.transaction_date === value;
  }
  m = /^postings:\((.*)\)$/.exec(text);
  if (m) {
    const tests = splitAnd(m[1] ?? "").map(postingTerm);
    return (t) => t.postings.some((p) => tests.every((test) => test(p)));
  }
  m = /^postings\.(.*)$/.exec(text);
  if (m) {
    const test = postingTerm(m[1] ?? "");
    return (t) => t.postings.some(test);
  }
  throw new Error(`Unsupported filter term: ${text}`);
}

function postingTerm(text: string): Test<Posting> {
  let m = new RegExp(`^account_name:${VALUE}$`).exec(text);
  if (m) {
    const name = unquote(m[1] ?? "");
    return (p) =>
      p.account_name === name || (p.account_name ?? "").startsWith(`${name}:`);
  }
  m = new RegExp(`^units\\.symbol(?::| = )${VALUE}$`).exec(text);
  if (m) {
    const symbol = unquote(m[1] ?? "");
    return (p) => p.units.symbol === symbol;
  }
  throw new Error(`Unsupported posting filter term: ${text}`);
}

/** The API's price filter (`base_symbol = "X"`, `price_date` compared to a
 * date), as the fake ledger understands it; anything else throws. */
export function priceFilter(filter: string | null): Test<Price> {
  const tests = splitAnd(filter ?? "").map((text): Test<Price> => {
    let m = new RegExp(`^base_symbol = ${VALUE}$`).exec(text);
    if (m) {
      const symbol = unquote(m[1] ?? "");
      return (p) => p.base_symbol === symbol;
    }
    m = new RegExp(`^price_date (>=|<=) ${VALUE}$`).exec(text);
    if (m) {
      const [, op, value = ""] = m;
      return (p) =>
        op === ">=" ? p.price_date >= value : p.price_date <= value;
    }
    throw new Error(`Unsupported price filter term: ${text}`);
  });
  return (p) => tests.every((test) => test(p));
}
