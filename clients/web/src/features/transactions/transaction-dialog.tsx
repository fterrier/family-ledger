import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { EditDialog, type Field } from "../../components/edit-dialog";
import { api, ApiError, errorMessage } from "../../lib/api";
import { AccountPicker } from "./account-picker";
import { transactionId } from "./api";
import { type Account, accountOptionsFor } from "./edit";
import { formatAmount } from "./format";
import type { Posting, Transaction } from "./rows";
import styles from "./transaction-dialog.module.css";

type PostingDraft = {
  account: string;
  amount: string;
  symbol: string;
  cost: string;
  price: string;
  narration: string | null;
};
type Draft = {
  transaction_date: string;
  payee: string;
  narration: string;
  postings: PostingDraft[];
};

/** Every field the dialog edits, as the update mask. */
const MASK = "transaction_date,payee,narration,postings";
const MONEY = /^(-?(?:\d+\.?\d*|\.\d+))\s+(\S+)$/;
const AMOUNT = /^-?(\d+\.?\d*|\.\d+)$/;

const moneyText = (m: { amount: string; symbol: string } | null | undefined) =>
  m ? `${m.amount} ${m.symbol}` : "";

/** The postings the dialog edits: the unassigned remainder is the server's. */
const toDraft = (t: Transaction): Draft => ({
  transaction_date: t.transaction_date,
  payee: t.payee ?? "",
  narration: t.narration ?? "",
  postings: t.postings
    .filter((p) => p.account)
    .map((p) => ({
      account: p.account_name ?? "",
      amount: p.units.amount,
      symbol: p.units.symbol,
      cost: moneyText(p.cost),
      price: moneyText(p.price),
      narration: p.narration ?? null,
    })),
});

/** The transaction the draft describes, or what is wrong with it. Only light
 * checks: the server validates the rest. */
function fromDraft(
  draft: Draft,
  base: Transaction,
  accounts: readonly Account[],
): Transaction | Error {
  const postings: Posting[] = [];
  for (const [i, p] of draft.postings.entries()) {
    const n = String(i + 1);
    const name = p.account.trim();
    const account = accounts.find((a) => a.account_name === name);
    if (name && !account)
      return new Error(`Posting ${n}: no account "${name}".`);
    if (!AMOUNT.test(p.amount.trim())) {
      return new Error(`Posting ${n}: the amount is a number, like -12.50.`);
    }
    const money = (label: string, text: string) => {
      if (!text.trim()) return null;
      const m = MONEY.exec(text.trim());
      return m?.[1] && m[2]
        ? { amount: m[1], symbol: m[2] }
        : new Error(
            `Posting ${n}: the ${label} is an amount and a currency, like 200 CHF.`,
          );
    };
    const cost = money("cost", p.cost);
    const price = money("price", p.price);
    if (cost instanceof Error) return cost;
    if (price instanceof Error) return price;
    const units = { amount: p.amount.trim(), symbol: p.symbol.trim() };
    postings.push({
      account: account?.name ?? null,
      account_name: account?.account_name ?? null,
      units,
      weight: units,
      cost,
      price,
      narration: p.narration,
    });
  }
  return {
    ...base,
    transaction_date: draft.transaction_date,
    payee: draft.payee || null,
    narration: draft.narration || null,
    postings,
  };
}

/** The draft a moment after the last keystroke, to preview it. */
function useSettled<T>(value: T, ms = 300): T {
  const [settled, setSettled] = useState(value);
  useEffect(() => {
    const timer = setTimeout(() => {
      setSettled(value);
    }, ms);
    return () => {
      clearTimeout(timer);
    };
  }, [value, ms]);
  return settled;
}

/** What the server would store (validate_only), to show the remainder. */
function Preview({
  transaction,
  draft,
  changed,
  accounts,
}: {
  transaction: Transaction;
  draft: Draft;
  changed: boolean;
  accounts: readonly Account[];
}) {
  const settled = useSettled(draft);
  const next = useMemo(
    () => fromDraft(settled, transaction, accounts),
    [settled, transaction, accounts],
  );
  const preview = useQuery({
    queryKey: ["transaction-preview", next],
    enabled: changed && !(next instanceof Error),
    retry: false,
    gcTime: 0,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      if (next instanceof Error) throw next;
      // Without the etag: the preview follows the current version.
      const { data, error } = await api.PATCH("/transactions/{transaction}", {
        params: {
          path: { transaction: transactionId(transaction.name) },
          query: { update_mask: MASK, validate_only: true },
        },
        body: { ...next, etag: null },
      });
      if (!data) throw new ApiError(error);
      return data;
    },
  });
  const problem =
    changed && next instanceof Error
      ? next.message
      : changed && preview.error
        ? errorMessage(preview.error)
        : null;
  const shown = changed ? preview.data : transaction;
  const remainder = shown?.postings.filter((p) => !p.account) ?? [];
  return (
    <>
      <div role="status" aria-label="Remainder" className={styles.remainder}>
        {!shown ? (
          <span className={styles.note}>Checking…</span>
        ) : remainder.length ? (
          remainder.map((p) => (
            <div key={p.units.symbol} className={styles.posting}>
              <span className={styles.unassigned}>Unassigned</span>{" "}
              <span className={styles.number}>
                {formatAmount(p.units.amount)}
              </span>{" "}
              <span className={styles.symbol}>{p.units.symbol}</span>
            </div>
          ))
        ) : (
          <span className={styles.note}>Balanced: nothing left to assign</span>
        )}
      </div>
      {problem && (
        <p role="alert" className={styles.problem}>
          {problem}
        </p>
      )}
    </>
  );
}

function Postings({
  draft,
  set,
  accounts,
  recent,
}: {
  draft: Draft;
  set: (patch: Partial<Draft>) => void;
  accounts: readonly Account[];
  recent: readonly string[];
}) {
  const options = useMemo(
    () => accountOptionsFor(accounts, draft.transaction_date, recent),
    [accounts, draft.transaction_date, recent],
  );
  const { postings } = draft;
  const change = (i: number, patch: Partial<PostingDraft>) => {
    set({
      postings: postings.map((p, j) => (j === i ? { ...p, ...patch } : p)),
    });
  };
  return (
    <fieldset className={styles.postings}>
      <legend>Postings</legend>
      <div className={styles.head} aria-hidden>
        <span>Account</span>
        <span className={styles.number}>Amount</span>
        <span>Currency</span>
        <span>Cost</span>
        <span>Price</span>
        <span />
      </div>
      {postings.map((p, i) => {
        const n = `Posting ${String(i + 1)}`;
        return (
          <div key={i} className={styles.posting}>
            <AccountPicker
              aria-label={`${n} account`}
              options={options}
              value={p.account}
              placeholder="Unassigned"
              onValueChange={(account) => {
                change(i, { account });
              }}
            />
            <input
              aria-label={`${n} amount`}
              className={styles.number}
              inputMode="decimal"
              value={p.amount}
              onChange={(e) => {
                change(i, { amount: e.target.value });
              }}
            />
            <input
              aria-label={`${n} currency`}
              value={p.symbol}
              onChange={(e) => {
                change(i, { symbol: e.target.value.toUpperCase() });
              }}
            />
            <input
              aria-label={`${n} cost`}
              placeholder="—"
              value={p.cost}
              onChange={(e) => {
                change(i, { cost: e.target.value });
              }}
            />
            <input
              aria-label={`${n} price`}
              placeholder="—"
              value={p.price}
              onChange={(e) => {
                change(i, { price: e.target.value });
              }}
            />
            <button
              type="button"
              className="ghost"
              aria-label={`Remove posting ${String(i + 1)}`}
              onClick={() => {
                set({ postings: postings.filter((_, j) => j !== i) });
              }}
            >
              Remove
            </button>
          </div>
        );
      })}
      <button
        type="button"
        className={`ghost ${styles.add ?? ""}`}
        onClick={() => {
          set({
            postings: [
              ...postings,
              {
                account: "",
                amount: "",
                symbol: postings.at(-1)?.symbol ?? "CHF",
                cost: "",
                price: "",
                narration: null,
              },
            ],
          });
        }}
      >
        Add posting
      </button>
    </fieldset>
  );
}

/** The edit dialog for one transaction. */
export function TransactionDialog({
  transaction,
  accounts,
  recent,
  onSave,
  onDelete,
  onClose,
}: {
  transaction: Transaction;
  accounts: readonly Account[];
  recent: readonly string[];
  onSave: (next: Transaction, mask: string) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const fields: Field<Draft>[] = [
    { key: "transaction_date", label: "Date", type: "date" },
    { key: "payee", label: "Payee", type: "text" },
    { key: "narration", label: "Narration", type: "text" },
    {
      key: "postings",
      render: (draft, set) => (
        <Postings draft={draft} set={set} accounts={accounts} recent={recent} />
      ),
    },
  ];
  return (
    <EditDialog
      title="Edit transaction"
      fields={fields}
      initial={toDraft(transaction)}
      onSave={async (draft) => {
        const next = fromDraft(draft, transaction, accounts);
        if (next instanceof Error) throw next;
        await onSave(next, MASK);
      }}
      onDelete={{ label: "Delete transaction", run: onDelete }}
      onClose={onClose}
      aside={(draft, changed) => (
        <Preview
          transaction={transaction}
          draft={draft}
          changed={changed}
          accounts={accounts}
        />
      )}
    />
  );
}
