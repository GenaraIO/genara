"use client";

import { TriangleAlert } from "lucide-react";
import { useT } from "@/i18n";
import type { UnfinishedReason } from "@genara-io/model";
import type { End } from "../model";
import { EndMark, EndName } from "./KindMark";
import styles from "./cards.module.scss";

type Props = {
  end: End;
  home?: string;
  access?: "read" | "readwrite";
  /** Why it looks unfinished. */
  loose?: UnfinishedReason;
  /** On a card that can be moved and chosen, the name is what opens it. */
  onOpen?: () => void;
};

/** What stands on the card of one element: its name, its kind and where it lives. */
export default function ElementFace({ end, home, access, loose, onOpen }: Props) {
  const t = useT("connection");
  const name = <EndName end={end} own />;
  return (
    <>
      <span className={styles.cardName}>
        <EndMark end={end} size={14} />
        {onOpen ? (
          <button
            type="button"
            className={`${styles.cardOpen} nodrag nopan`}
            onClick={(event) => {
              // With a key held down the card is chosen.
              if (event.shiftKey || event.metaKey || event.ctrlKey) return;
              event.stopPropagation();
              onOpen();
            }}>
            {name}
          </button>
        ) : (
          name
        )}
      </span>
      <span className={styles.cardCounts}>
        <span className={styles.name}>{[t(`kind.${end.type}`), home].filter(Boolean).join(" · ")}</span>
        {loose ? (
          <span className={styles.loose}>
            <TriangleAlert size={12} aria-hidden />
            {t(`loose.${loose}`)}
          </span>
        ) : (
          access && <span>{t(`level.${access}`)}</span>
        )}
      </span>
    </>
  );
}
