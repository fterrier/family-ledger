import { useActionState, useState } from "react";
import { useNavigate } from "react-router";
import { api } from "../../lib/api";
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
    </section>
  );
}
