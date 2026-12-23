import { useQuery } from "@tanstack/react-query";
import { useActionState, useId, useState } from "react";
import { useNavigate } from "react-router";
import { api, ApiError } from "../../lib/api";
import { getDefaultCurrency, setDefaultCurrency } from "../../lib/preferences";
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

/** The ledger's commodities, by symbol. */
function useCommoditySymbols() {
  return useQuery({
    queryKey: ["commodities"],
    queryFn: async () => {
      const symbols: string[] = [];
      let page_token: string | undefined;
      do {
        const { data, error } = await api.GET("/commodities", {
          params: {
            query: { page_size: 100, ...(page_token && { page_token }) },
          },
        });
        if (!data) throw new ApiError(error);
        symbols.push(...data.commodities.map((c) => c.symbol));
        page_token = data.next_page_token;
      } while (page_token);
      return symbols.sort();
    },
  });
}

/** What new entries start with, chosen here for this browser. */
function NewEntries() {
  const symbols = useCommoditySymbols().data ?? [];
  const [currency, setCurrency] = useState(() => getDefaultCurrency() ?? "");
  const id = useId();
  return (
    <div className={styles.card}>
      <h2>New entries</h2>
      <p className={styles.hint}>Stored in this browser only.</p>
      <div className={styles.label}>
        <label htmlFor={id}>Default currency</label>
        <select
          id={id}
          value={currency}
          onChange={(e) => {
            setCurrency(e.target.value);
            setDefaultCurrency(e.target.value || null);
          }}
        >
          <option value="">Not set: the newest transaction's</option>
          {symbols.map((symbol) => (
            <option key={symbol}>{symbol}</option>
          ))}
        </select>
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
    <section>
      <h1>Settings</h1>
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
      {connected && <NewEntries />}
    </section>
  );
}
