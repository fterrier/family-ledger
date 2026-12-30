import { useActionState, useId, useMemo, useState } from "react";
import { useNavigate } from "react-router";
import { Page } from "../../components/page";
import { api } from "../../lib/api";
import { useCommodities } from "../../lib/ledger";
import {
  getDefaultCurrency,
  getPriceDecimals,
  setDefaultCurrency,
  setPriceDecimals,
} from "../../lib/preferences";
import { clearToken, getToken, setToken } from "../../lib/token";
import styles from "./settings.module.css";

async function checkToken(token: string): Promise<string | null> {
  try {
    const { response } = await api.GET("/accounts", {
      params: { query: { page_size: 1 } },
      headers: { Authorization: `Bearer ${token}` },
    });
    if (response.ok) return null;
    return response.status === 401
      ? "The API rejected this token."
      : `The API returned an error (${String(response.status)}).`;
  } catch {
    return "Cannot reach the API.";
  }
}

const DECIMALS = [0, 1, 2, 3, 4, 5, 6, 7, 8];

/** Preferences of this browser: what new entries start with, and how
 * prices are shown. */
function Preferences() {
  const commodities = useCommodities().data;
  const symbols = useMemo(
    () => (commodities ?? []).map((c) => c.symbol).sort(),
    [commodities],
  );
  const [currency, setCurrency] = useState(() => getDefaultCurrency() ?? "");
  const [decimals, setDecimals] = useState(getPriceDecimals);
  const id = useId();
  return (
    <div className={styles.card}>
      <h2>Preferences</h2>
      <p className={styles.hint}>Stored in this browser only.</p>
      <div className={styles.form}>
        <div className={styles.label}>
          <label htmlFor={`${id}-currency`}>Default currency</label>
          <select
            id={`${id}-currency`}
            value={currency}
            onChange={(e) => {
              setCurrency(e.target.value);
              setDefaultCurrency(e.target.value || null);
            }}
          >
            <option value="">Not set</option>
            {symbols.map((symbol) => (
              <option key={symbol}>{symbol}</option>
            ))}
          </select>
        </div>
        <div className={styles.label}>
          <label htmlFor={`${id}-decimals`}>Price decimals</label>
          <select
            id={`${id}-decimals`}
            value={decimals}
            onChange={(e) => {
              setDecimals(Number(e.target.value));
              setPriceDecimals(Number(e.target.value));
            }}
          >
            {DECIMALS.map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </div>
      </div>
    </div>
  );
}

export function SettingsPage() {
  const navigate = useNavigate();
  const [connected, setConnected] = useState(() => getToken() !== null);
  const [error, connect, pending] = useActionState(
    async (_: string | null, form: FormData) => {
      const token = (form.get("token") as string).trim();
      const failure = await checkToken(token);
      if (failure) return failure;
      setToken(token);
      void navigate("/");
      return null;
    },
    null,
  );

  return (
    <Page title="Settings">
      <div className={styles.card}>
        <h2>Ledger API</h2>
        <p className={styles.hint}>
          The token is stored in this browser only and sent with every request.
        </p>
        {connected ? (
          <div className={styles.connected}>
            <span className={styles.ok}>Connected</span>
            <button
              type="button"
              onClick={() => {
                clearToken();
                setConnected(false);
              }}
            >
              Disconnect
            </button>
          </div>
        ) : (
          <form action={connect} className={styles.form}>
            <label className={styles.label}>
              API token
              <input name="token" type="password" required autoComplete="off" />
            </label>
            {error && (
              <p role="alert" className={styles.error}>
                {error}
              </p>
            )}
            <button className="primary" disabled={pending}>
              {pending ? "Connecting…" : "Connect"}
            </button>
          </form>
        )}
      </div>
      {connected && <Preferences />}
    </Page>
  );
}
