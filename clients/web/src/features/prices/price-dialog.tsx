import { useMemo, useState } from "react";
import { LabelLine, MoneyField } from "../../components/dialog-lines";
import { EditDialog, type Field } from "../../components/edit-dialog";
import { Picker } from "../../components/picker";
import { AMOUNT } from "../../lib/format";
import type { Price, PriceInput } from "./api";

type Draft = {
  base_symbol: string;
  price_date: string;
  amount: string;
  symbol: string;
};

/** The dialog for one price (null for a new one, on `date` in `symbol`):
 * the commodity, its date, and what one unit is worth. */
export function PriceDialog({
  price,
  date,
  symbol,
  commodities,
  onSave,
  onDelete,
  onClose,
}: {
  price: Price | null;
  date: string;
  symbol: string;
  /** The commodity symbols to suggest. */
  commodities: readonly string[];
  onSave: (body: PriceInput) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const [initial] = useState<Draft>(() => ({
    base_symbol: price?.base_symbol ?? "",
    price_date: price?.price_date ?? date,
    amount: price?.quote.amount ?? "",
    symbol: price?.quote.symbol ?? symbol,
  }));
  const options = useMemo(
    () => ({ open: commodities, closed: [] }),
    [commodities],
  );
  const fields: Field<Draft>[] = [
    {
      key: "base_symbol",
      placement: "title",
      render: (draft, set) => (
        <Picker
          suggestOnFocus={false}
          aria-label="Commodity"
          placeholder="Commodity"
          options={options}
          value={draft.base_symbol}
          onValueChange={(base_symbol) => {
            set({ base_symbol });
          }}
        />
      ),
    },
    { key: "price_date", label: "Date", type: "date", placement: "corner" },
    {
      key: "amount",
      placement: "body",
      render: (draft, set) => (
        <LabelLine label="Price of one unit" last>
          <MoneyField
            amount={draft.amount}
            symbol={draft.symbol}
            onAmount={(amount) => {
              set({ amount });
            }}
            onSymbol={(symbol) => {
              set({ symbol });
            }}
          />
        </LabelLine>
      ),
    },
  ];
  return (
    <EditDialog
      entity="price"
      isNew={!price}
      fields={fields}
      initial={initial}
      onSave={async (draft) => {
        const amount = draft.amount.trim();
        if (!AMOUNT.test(amount)) {
          throw new Error("The price is a number, like 118.40.");
        }
        await onSave({
          price_date: draft.price_date,
          base_symbol: draft.base_symbol.trim(),
          quote: { amount, symbol: draft.symbol.trim() },
        });
      }}
      onDelete={onDelete}
      onClose={onClose}
    />
  );
}
