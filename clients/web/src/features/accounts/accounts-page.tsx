import { useMemo, useState } from "react";
import { RowButton } from "../../components/list";
import list from "../../components/list.module.css";
import { Card, Page } from "../../components/page";
import { cx } from "../../lib/cx";
import { useAccounts, useLedgerWrites } from "../transactions/api";
import type { Account } from "../transactions/edit";
import { AccountDialog } from "./account-dialog";
import styles from "./accounts.module.css";
import { accountTree } from "./tree";

/** The accounts, as a tree; each opens in its dialog. */
export function AccountsPage() {
  const accounts = useAccounts();
  const writes = useLedgerWrites();
  /** The account in the dialog: null for a new one. */
  const [opened, setOpened] = useState<{ account: Account | null } | null>(
    null,
  );
  const rows = useMemo(() => accountTree(accounts.data ?? []), [accounts.data]);
  const count = accounts.data?.length;

  return (
    <Page
      title="Accounts"
      count={
        count !== undefined &&
        `${String(count)} ${count === 1 ? "account" : "accounts"}`
      }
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
        <div role="treegrid" aria-label="Accounts" className={list.scroll}>
          <div role="rowgroup" className={list.head}>
            <div role="row" className={styles.row}>
              <span role="columnheader">Account</span>
              <span role="columnheader">Opens</span>
              <span role="columnheader">Closes</span>
              <span role="columnheader" />
            </div>
          </div>
          {accounts.isPending && (
            <p className={list.status}>Loading accounts…</p>
          )}
          <div role="rowgroup" className={list.body}>
            {rows.map(({ path, label, depth, account }) => (
              <div
                key={path}
                role="row"
                aria-level={depth + 1}
                className={cx(
                  styles.row,
                  styles.line,
                  !account && styles.group,
                )}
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
              </div>
            ))}
          </div>
        </div>
      </Card>
    </Page>
  );
}
