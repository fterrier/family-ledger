import { useState } from "react";
import { InputLine } from "../../components/dialog-lines";
import { EditDialog, type Field } from "../../components/edit-dialog";
import type { Commodity } from "../../lib/ledger";
import type { CommodityInput } from "./api";

type Draft = { symbol: string; ticker: string };

/** The dialog for one commodity (null for a new one): its symbol and its
 * ticker. */
export function CommodityDialog({
  commodity,
  onSave,
  onDelete,
  onClose,
}: {
  commodity: Commodity | null;
  onSave: (body: CommodityInput) => Promise<void>;
  onDelete: () => Promise<void>;
  onClose: () => void;
}) {
  const [initial] = useState<Draft>(() => ({
    symbol: commodity?.symbol ?? "",
    ticker: commodity?.ticker ?? "",
  }));
  const fields: Field<Draft>[] = [
    { key: "symbol", label: "Symbol", type: "text", placement: "title" },
    {
      key: "ticker",
      placement: "body",
      render: (draft, set) => (
        <InputLine
          label="Ticker"
          value={draft.ticker}
          last
          onChange={(ticker) => {
            set({ ticker });
          }}
        />
      ),
    },
  ];
  return (
    <EditDialog
      entity="commodity"
      isNew={!commodity}
      fields={fields}
      initial={initial}
      onSave={(draft) =>
        onSave({
          symbol: draft.symbol.trim(),
          ticker: draft.ticker.trim() || null,
        })
      }
      onDelete={onDelete}
      onClose={onClose}
    />
  );
}
