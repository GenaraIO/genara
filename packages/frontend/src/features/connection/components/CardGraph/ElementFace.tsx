"use client";

import { TriangleAlert } from "lucide-react";
import { useT } from "@/i18n";
import type { Loose } from "../../graph/loose";
import type { End } from "../../graph/model";
import { EndMark, EndName } from "../KindMark";
import styles from "./CardGraph.module.scss";

type Props = {
  end: End;
  home?: string;
  access?: "read" | "readwrite";
  /** Why it looks unfinished. */
  loose?: Loose;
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
