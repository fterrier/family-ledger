import type { ReactNode } from "react";
import styles from "./page.module.css";

/** A page: its title, what it counts (once known), its actions on the
 * right, then its content. */
export function Page({
  title,
  count,
  actions,
  children,
}: {
  title: string;
  count?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <h1>{title}</h1>
        {count != null && count !== false && (
          <span className={styles.count}>{count}</span>
        )}
        <div className={styles.actions}>{actions}</div>
      </header>
      {children}
    </section>
  );
}

/** The panel a page's list fills. */
export function Card({ children }: { children: ReactNode }) {
  return <div className={styles.card}>{children}</div>;
}
