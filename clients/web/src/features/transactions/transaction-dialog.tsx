import { keepPreviousData, useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useState } from "react";
import { EditDialog, type Field } from "../../components/edit-dialog";
import { api, ApiError, errorMessage } from "../../lib/api";
import { AccountPicker } from "./account-picker";
import { type TransactionInput, transactionId } from "./api";
import { type Account, accountOptionsFor } from "./edit";
import { formatAmount } from "./format";
import type { Transaction } from "./rows";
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
  /** The currency of new posting lines. */
  symbol: string;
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

const emptyPosting = (symbol: string): PostingDraft => ({
  account: "",
  amount: "",
  symbol,
  cost: "",
  price: "",
  narration: null,
});

/** The postings the dialog edits: the unassigned remainder is the server's. */
const toDraft = (t: Transaction): Draft => ({
  symbol: t.postings[0]?.units.symbol ?? "CHF",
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
 * checks: the server validates the rest. A line with neither account nor
 * amount is left out; one without an amount gets the rest (server-side). */
function fromDraft(
  draft: Draft,
  accounts: readonly Account[],
): TransactionInput | Error {
  const postings: TransactionInput["postings"] = [];
  for (const [i, p] of draft.postings.entries()) {
    const n = String(i + 1);
    const name = p.account.trim();
    const amount = p.amount.trim();
    if (!name && !amount) continue;
    const account = accounts.find((a) => a.account_name === name);
    if (name && !account)
      return new Error(`Posting ${n}: no account "${name}".`);
    if (amount && !AMOUNT.test(amount)) {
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
    postings.push({
      account: account?.name ?? null,
      ...(amount && { units: { amount, symbol: p.symbol.trim() } }),
      cost,
      price,
      narration: p.narration,
    });
  }
  return {
    transaction_date: draft.transaction_date,
    payee: draft.payee || null,
    narration: draft.narration || null,
    postings,
  };
}

/** What the server would store (validate_only): the created transaction,
 * or the update of `transaction`. Without the etag: the preview follows the
 * current version. */
async function preview(
  transaction: Transaction | null,
  body: TransactionInput,
): Promise<Transaction> {
  const { data, error } = transaction
    ? await api.PATCH("/transactions/{transaction}", {
        params: {
          path: { transaction: transactionId(transaction.name) },
          query: { update_mask: MASK, validate_only: true },
        },
        body: { ...body, etag: null },
      })
    : await api.POST("/transactions", {
        params: { query: { validate_only: true } },
        body,
      });
  if (!data) throw new ApiError(error);
  return data;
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

/** The remainder (unassigned postings) of the server's preview. */
function Preview({
  transaction,
  draft,
  changed,
  accounts,
}: {
  transaction: Transaction | null;
  draft: Draft;
  changed: boolean;
  accounts: readonly Account[];
}) {
  const settled = useSettled(draft);
  const next = useMemo(() => fromDraft(settled, accounts), [settled, accounts]);
  const query = useQuery({
    queryKey: ["transaction-preview", transaction?.name ?? null, next],
    enabled: changed && !(next instanceof Error),
    retry: false,
    gcTime: 0,
    placeholderData: keepPreviousData,
    queryFn: () => {
      if (next instanceof Error) throw next;
      return preview(transaction, next);
    },
  });
  if (!changed && !transaction) return null;
  const problem =
    changed && next instanceof Error
      ? next.message
      : changed && query.error
        ? errorMessage(query.error)
        : null;
  const shown = changed ? query.data : transaction;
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
              placeholder="rest"
              title="Left empty, it takes whatever balances the transaction"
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
              emptyPosting(postings.at(-1)?.symbol ?? draft.symbol),
            ],
          });
        }}
      >
        Add posting
      </button>
    </fieldset>
  );
}

/** The dialog for one transaction: editing `transaction`, or a new one on
 * `date` (new posting lines in `symbol`). */
export function TransactionDialog({
  transaction,
  date,
  symbol,
  accounts,
  recent,
  onSave,
  onDelete,
  onClose,
}: {
  transaction: Transaction | null;
  date: string;
  symbol: string;
  accounts: readonly Account[];
  recent: readonly string[];
  /** Writes the transaction; the mask is for an update. */
  onSave: (body: TransactionInput, mask: string) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const [initial] = useState<Draft>(() =>
    transaction
      ? toDraft(transaction)
      : {
          symbol,
          transaction_date: date,
          payee: "",
          narration: "",
          postings: [emptyPosting(symbol), emptyPosting(symbol)],
        },
  );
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
      title={transaction ? "Edit transaction" : "New transaction"}
      saveLabel={transaction ? "Save" : "Create"}
      fields={fields}
      initial={initial}
      onSave={async (draft) => {
        const body = fromDraft(draft, accounts);
        if (body instanceof Error) throw body;
        await onSave(body, MASK);
      }}
      {...(transaction && {
        onDelete: { label: "Delete transaction", run: onDelete },
      })}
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
