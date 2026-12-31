import { Navigate, NavLink, Outlet, Route, Routes } from "react-router";
import { AccountsPage } from "../features/accounts/accounts-page";
import { CommoditiesPage } from "../features/commodities/commodities-page";
import { ImportPage } from "../features/import/import-page";
import { PricesPage } from "../features/prices/prices-page";
import { SettingsPage } from "../features/settings/settings-page";
import { TransactionsPage } from "../features/transactions/transactions-page";
import { getToken } from "../lib/token";
import "./app.css";

const icon = (path: string) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden="true"
  >
    <path d={path} />
  </svg>
);

const navClass = ({ isActive }: { isActive: boolean }) =>
  `nav-link${isActive ? " active" : ""}`;

function Layout() {
  return (
    <div className="shell">
      <nav className="sidebar" aria-label="Main">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true">
            FL
          </span>
          Family Ledger
        </div>
        <NavLink to="/" end className={navClass}>
          {icon("M4 6h16M4 12h16M4 18h10")}
          Ledger
        </NavLink>
        <NavLink to="/accounts" className={navClass}>
          {icon("M4 4v16M4 8h6M4 16h6M13 5h7v6h-7zM13 13h7v6h-7z")}
          Accounts
        </NavLink>
        <NavLink to="/commodities" className={navClass}>
          {icon("M12 3 4 7.5l8 4.5 8-4.5zM4 12l8 4.5 8-4.5M4 16.5 12 21l8-4.5")}
          Commodities
        </NavLink>
        <NavLink to="/prices" className={navClass}>
          {icon("M4 18l5-6 4 3 7-9M15 6h5v5")}
          Prices
        </NavLink>
        <NavLink to="/import" className={navClass}>
          {icon("M12 4v11m0 0-4-4m4 4 4-4M4 16v4h16v-4")}
          Import
        </NavLink>
        <div className="sidebar-bottom">
          <NavLink to="/settings" className={navClass}>
            {icon(
              "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM4 12h2m12 0h2M12 4v2m0 12v2M6.3 6.3l1.4 1.4m8.6 8.6 1.4 1.4m0-11.4-1.4 1.4m-8.6 8.6-1.4 1.4",
            )}
            Settings
          </NavLink>
        </div>
      </nav>
      <main className="content">
        <Outlet />
      </main>
    </div>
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
          <Route path="/accounts" element={<AccountsPage />} />
          <Route path="/commodities" element={<CommoditiesPage />} />
          <Route path="/prices" element={<PricesPage />} />
          <Route path="/import" element={<ImportPage />} />
        </Route>
      </Route>
    </Routes>
  );
}
