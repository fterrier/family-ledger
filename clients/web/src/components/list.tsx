import type { ReactNode } from "react";
import { cx } from "../lib/cx";
import styles from "./list.module.css";

/** An action at the end of a list's row, shown while the row is hovered. */
export function RowButton({
  label,
  title,
  onClick,
  children,
}: {
  /** The accessible name, when the text alone does not say which row. */
  label?: string | undefined;
  title: string;
  onClick: () => void;
  children: ReactNode;
}) {
  return (
    <button
      type="button"
      className={cx("ghost", styles.reveal)}
      aria-label={label}
      title={title}
      onClick={onClick}
    >
      {children}
    </button>
  );
}
