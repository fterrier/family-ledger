import { useMemo, useState } from "react";
import { List, ListRow, RowButton } from "../../components/list";
import list from "../../components/list.module.css";
import { Card, Page } from "../../components/page";
import { count } from "../../lib/format";
import { type Commodity, useCommodities } from "../../lib/ledger";
import { useCommodityWrites } from "./api";
import { CommodityDialog } from "./commodity-dialog";
import styles from "./commodities.module.css";

/** The commodities, by symbol; each opens in its dialog. */
export function CommoditiesPage() {
  const commodities = useCommodities();
  const writes = useCommodityWrites();
  /** The commodity in the dialog: null for a new one. */
  const [opened, setOpened] = useState<{ commodity: Commodity | null } | null>(
    null,
  );
  // By symbol: a new one takes its place.
  const rows = useMemo(
    () =>
      [...(commodities.data ?? [])].sort((a, b) =>
        a.symbol.localeCompare(b.symbol),
      ),
    [commodities.data],
  );

  return (
    <Page
      title="Commodities"
      count={
        commodities.data &&
        count(commodities.data.length, "commodity", "commodities")
      }
      actions={
        <button
          type="button"
          className="primary"
          onClick={() => {
            setOpened({ commodity: null });
          }}
        >
          New
        </button>
      }
    >
      {opened && (
        <CommodityDialog
          commodity={opened.commodity}
          onSave={async (body) => {
            await writes.saveCommodity(opened.commodity, body);
          }}
          onDelete={async () => {
            if (opened.commodity)
              await writes.deleteCommodity(opened.commodity);
          }}
          onClose={() => {
            setOpened(null);
          }}
        />
      )}
      {commodities.isError && (
        <div className="banner">
          <span role="alert">Could not load commodities.</span>
        </div>
      )}
      <Card>
        <List
          label="Commodities"
          columns={styles.columns}
          headers={["Symbol", "Ticker"]}
          status={
            commodities.isPending
              ? "Loading commodities…"
              : rows.length === 0
                ? "No commodities yet."
                : null
          }
        >
          {rows.map((commodity) => (
            <ListRow key={commodity.name} columns={styles.columns}>
              <span role="gridcell">{commodity.symbol}</span>
              <span role="gridcell">{commodity.ticker}</span>
              <span role="gridcell" className={list.actions}>
                <RowButton
                  label={`Edit commodity ${commodity.symbol}`}
                  title="Edit symbol and ticker"
                  onClick={() => {
                    setOpened({ commodity });
                  }}
                >
                  Edit
                </RowButton>
              </span>
            </ListRow>
          ))}
        </List>
      </Card>
    </Page>
  );
}
