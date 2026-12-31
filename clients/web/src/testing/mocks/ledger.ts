import { VERSION } from "../version";
import type { components } from "../../lib/api-schema";

type Account = components["schemas"]["AccountResource"];
type Transaction = components["schemas"]["TransactionResource"];
type BalanceAssertion = components["schemas"]["BalanceAssertionResource"];
type DoctorIssue = components["schemas"]["DoctorIssue"];
type Attachment = components["schemas"]["AttachmentResource"];
type Commodity = components["schemas"]["CommodityResource"];
type Price = components["schemas"]["PriceResource"];
type Importer = components["schemas"]["ImporterResource"];
type ImportResult = components["schemas"]["ImportResult"];

/** An import as the fake ledger received it: the files by field name, and
 * the one-off config. */
export type ImportRun = {
  importer: string;
  files: Record<string, string>;
  config_override: unknown;
};

/** In-memory stand-in for the ledger behind the API, reset before each test.
 * Doctor issues are not computed: tests set the issues the doctor reports. */
export const ledger = {
  accounts: [] as Account[],
  commodities: [] as Commodity[],
  prices: [] as Price[],
  importers: [] as Importer[],
  /** The imports run, and what the next one answers. */
  imports: [] as ImportRun[],
  importResult: {} as ImportResult,
  transactions: [] as Transaction[],
  balanceAssertions: [] as BalanceAssertion[],
  attachments: [] as Attachment[],
  issues: [] as DoctorIssue[],
  /** The files uploaded, by attachment name. */
  uploads: [] as { name: string; file: string }[],
};

export function resetLedger(): void {
  ledger.accounts = [];
  ledger.commodities = [];
  ledger.prices = [];
  ledger.importers = [];
  ledger.imports = [];
  ledger.importResult = {};
  ledger.transactions = [];
  ledger.balanceAssertions = [];
  ledger.attachments = [];
  ledger.issues = [];
  ledger.uploads = [];
}

/** Import metadata of a transaction imported at `timestamp`. */
export const importedAt = (timestamp: string) => ({
  source_native_ids: [],
  import_timestamp: timestamp,
});

/** Adds an importer, as a plugin declares it. */
export function addImporter(
  plugin: string,
  displayName: string,
  declared: Pick<Importer, "file_descriptors" | "schema" | "config"> = {},
): Importer {
  const importer: Importer = {
    name: `importers/${plugin}`,
    plugin_name: plugin,
    display_name: displayName,
    config: {},
    schema: { type: "object", properties: {} },
    file_descriptors: [],
    ...declared,
  };
  ledger.importers.push(importer);
  return importer;
}

/** Adds the price of one `base` in `quote` on `date`. */
export function addPrice(
  date: string,
  base: string,
  amount: string,
  quote = "CHF",
): Price {
  const price: Price = {
    ...VERSION,
    name: `prices/prc_${String(ledger.prices.length + 1)}`,
    price_date: date,
    base_symbol: base,
    quote: { amount, symbol: quote },
  };
  ledger.prices.push(price);
  return price;
}

export function addCommodity(
  symbol: string,
  ticker: string | null = null,
): Commodity {
  const commodity: Commodity = {
    ...VERSION,
    name: `commodities/${symbol}`,
    symbol,
    ticker,
  };
  ledger.commodities.push(commodity);
  return commodity;
}

/** Adds an account (open from 2000-01-01 unless given) and returns it. */
export function addAccount(
  accountName: string,
  dates: { start?: string; end?: string } = {},
): Account {
  const account: Account = {
    ...VERSION,
    name: `accounts/acc-${String(ledger.accounts.length + 1)}`,
    account_name: accountName,
    effective_start_date: dates.start ?? "2000-01-01",
    effective_end_date: dates.end ?? null,
  };
  ledger.accounts.push(account);
  return account;
}

function accountResource(accountName: string): string {
  const existing = ledger.accounts.find((a) => a.account_name === accountName);
  return (existing ?? addAccount(accountName)).name;
}

/** A posting as `[account name or null (unassigned), amount, symbol]`. */
export type PostingSpec = [
  account: string | null,
  amount: string,
  symbol?: string,
];

/** Adds a transaction (and any missing accounts); weights equal units. */
export function addTransaction(
  date: string,
  payee: string | null,
  postings: PostingSpec[],
  extra: Partial<Transaction> = {},
): Transaction {
  const transaction: Transaction = {
    name: `transactions/txn-${String(ledger.transactions.length + 1)}`,
    transaction_date: date,
    payee,
    narration: null,
    ...VERSION,
    postings: postings.map(([account, amount, symbol = "CHF"]) => ({
      account: account === null ? null : accountResource(account),
      account_name: account,
      units: { amount, symbol },
      weight: { amount, symbol },
    })),
    ...extra,
  };
  ledger.transactions.push(transaction);
  return transaction;
}

export function addBalanceAssertion(
  date: string,
  accountName: string,
  amount: string,
  symbol = "CHF",
): BalanceAssertion {
  const assertion: BalanceAssertion = {
    ...VERSION,
    name: `balanceAssertions/bal_${String(ledger.balanceAssertions.length + 1)}`,
    assertion_date: date,
    account: accountResource(accountName),
    amount: { amount, symbol },
  };
  ledger.balanceAssertions.push(assertion);
  return assertion;
}

/** Adds an attachment, stored (with a document link) unless given. */
export function addAttachment(
  date: string,
  accountName: string,
  filename: string,
  extra: Partial<Attachment> = {},
): Attachment {
  const id = String(ledger.attachments.length + 1);
  const attachment: Attachment = {
    ...VERSION,
    name: `attachments/att_${id}`,
    attachment_date: date,
    account: accountResource(accountName),
    original_filename: filename,
    media_type: "application/pdf",
    status: "stored",
    document_url: `https://paperless.example/documents/${id}/`,
    ...extra,
  };
  ledger.attachments.push(attachment);
  return attachment;
}
