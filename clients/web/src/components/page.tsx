import type { ReactNode } from "react";
import styles from "./page.module.css";

/** A page: its title, what it counts (once known), what changed in its
 * list (it may come and go: the title line has room, nothing moves), its
 * actions on the right, then its content. */
export function Page({
  title,
  count,
  status,
  actions,
  children,
}: {
  title: string;
  count?: ReactNode;
  status?: ReactNode;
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
        {status}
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
