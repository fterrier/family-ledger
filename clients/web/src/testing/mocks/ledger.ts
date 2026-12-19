import type { components } from "../../lib/api-schema";

type Account = components["schemas"]["AccountResource"];
type Transaction = components["schemas"]["TransactionResource"];

/** In-memory stand-in for the ledger behind the API, reset before each test. */
export const ledger = {
  accounts: [] as Account[],
  transactions: [] as Transaction[],
};

export function resetLedger(): void {
  ledger.accounts = [];
  ledger.transactions = [];
}

/** Adds an account (open from 2000-01-01 unless given) and returns it. */
export function addAccount(
  accountName: string,
  dates: { start?: string; end?: string } = {},
): Account {
  const account: Account = {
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
  payee: string,
  postings: PostingSpec[],
  extra: Partial<Transaction> = {},
): Transaction {
  const transaction: Transaction = {
    name: `transactions/txn-${String(ledger.transactions.length + 1)}`,
    transaction_date: date,
    payee,
    narration: null,
    update_time: 1,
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
