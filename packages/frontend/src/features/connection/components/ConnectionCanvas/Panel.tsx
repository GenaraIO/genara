"use client";

import type { ReactNode } from "react";
import { X } from "lucide-react";
import styles from "./ConnectionCanvas.module.scss";

export const PANEL_WIDTH = 348;
/** What the canvas leaves free for it. */
export const PANEL_ASIDE = PANEL_WIDTH + 24;

type Props = { title: string; label: string; closeLabel: string; onClose: () => void; children: ReactNode };

/** The panel on the right of the canvas. */
export default function Panel({ title, label, closeLabel, onClose, children }: Props) {
  return (
    <aside className={styles.panel} aria-label={label} style={{ width: PANEL_WIDTH }}>
      <header>
        <h2>{title}</h2>
        <button type="button" onClick={onClose} aria-label={closeLabel}>
          <X size={15} />
        </button>
      </header>
      <div className={styles.panelBody}>{children}</div>
    </aside>
  );
}
