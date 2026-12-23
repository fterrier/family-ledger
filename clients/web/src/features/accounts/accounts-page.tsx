import { useMemo, useState } from "react";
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
        <div className={styles.scroll}>
          <table role="treegrid" aria-label="Accounts" className={styles.tree}>
            <thead>
              <tr>
                <th>Account</th>
                <th className={styles.when}>Opens</th>
                <th className={styles.when}>Closes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr
                  key={row.path}
                  aria-level={row.depth + 1}
                  className={cx(!row.account && styles.group)}
                >
                  <td style={{ paddingLeft: 16 + row.depth * 20 }}>
                    {row.account ? (
                      <button
                        type="button"
                        className={styles.name}
                        aria-label={`Edit account ${row.path}`}
                        title={row.path}
                        onClick={() => {
                          setOpened({ account: row.account });
                        }}
                      >
                        {row.label}
                      </button>
                    ) : (
                      row.label
                    )}
                  </td>
                  <td className={styles.date}>
                    {row.account?.effective_start_date}
                  </td>
                  <td className={styles.date}>
                    {row.account?.effective_end_date}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </Page>
  );
}
