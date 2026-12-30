import { useMemo, useState } from "react";
import { List, ListRow, RowButton } from "../../components/list";
import list from "../../components/list.module.css";
import { Card, Page } from "../../components/page";
import { cx } from "../../lib/cx";
import { count } from "../../lib/format";
import { type Account, useAccounts } from "../../lib/ledger";
import { AccountDialog } from "./account-dialog";
import { useAccountWrites } from "./api";
import styles from "./accounts.module.css";
import { accountTree } from "./tree";

/** The accounts, as a tree; each opens in its dialog. */
export function AccountsPage() {
  const accounts = useAccounts();
  const writes = useAccountWrites();
  /** The account in the dialog: null for a new one. */
  const [opened, setOpened] = useState<{ account: Account | null } | null>(
    null,
  );
  const rows = useMemo(() => accountTree(accounts.data ?? []), [accounts.data]);

  return (
    <Page
      title="Accounts"
      count={accounts.data && count(accounts.data.length, "account")}
      actions={
        <button
          type="button"
          className="primary"
          onClick={() => {
            setOpened({ account: null });
          }}
        >
          New
        </button>
      }
    >
      {opened && (
        <AccountDialog
          account={opened.account}
          onSave={async (body) => {
            await writes.saveAccount(opened.account, body);
          }}
          onClose={() => {
            setOpened(null);
          }}
        />
      )}
      {accounts.isError && (
        <div className="banner">
          <span role="alert">Could not load accounts.</span>
        </div>
      )}
      <Card>
        <List
          label="Accounts"
          tree
          columns={styles.columns}
          headers={["Account", "Opens", "Closes"]}
          status={
            accounts.isPending
              ? "Loading accounts…"
              : rows.length === 0
                ? "No accounts yet."
                : null
          }
        >
          {rows.map(({ path, label, depth, account }) => (
            <ListRow
              key={path}
              columns={styles.columns}
              level={depth + 1}
              className={cx(!account && styles.group)}
            >
              <span
                role="gridcell"
                title={path}
                style={{ paddingLeft: 8 + depth * 20 }}
              >
                {label}
              </span>
              <span role="gridcell" className={list.date}>
                {account?.effective_start_date}
              </span>
              <span role="gridcell" className={list.date}>
                {account?.effective_end_date}
              </span>
              <span role="gridcell" className={list.actions}>
                {account && (
                  <RowButton
                    label={`Edit account ${path}`}
                    title="Edit name and dates"
                    onClick={() => {
                      setOpened({ account });
                    }}
                  >
                    Edit
                  </RowButton>
                )}
              </span>
            </ListRow>
          ))}
        </List>
      </Card>
    </Page>
  );
}
