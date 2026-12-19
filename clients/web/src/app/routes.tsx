import { Link, Navigate, Outlet, Route, Routes } from "react-router";
import { SettingsPage } from "../features/settings/settings-page";
import { TransactionsPage } from "../features/transactions/transactions-page";
import { getToken } from "../lib/token";

function Layout() {
  return (
    <>
      <nav className="app-nav">
        <Link to="/">Transactions</Link>
        <Link to="/settings">Settings</Link>
      </nav>
      <main>
        <Outlet />
      </main>
    </>
  );
}

function RequireToken() {
  return getToken() ? <Outlet /> : <Navigate to="/settings" replace />;
}

export function AppRoutes() {
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/settings" element={<SettingsPage />} />
        <Route element={<RequireToken />}>
          <Route path="/" element={<TransactionsPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
