"use client";

import { useT } from "@/i18n";
import type { End } from "../../graph/model";
import { EndMark, EndName } from "../KindMark";
import styles from "./CardGraph.module.scss";

type Props = {
  end: End;
  home?: string;
  access?: "read" | "readwrite";
  /** On a card that can be moved and chosen, the name is what opens the element. */
  onOpen?: () => void;
};

/** What stands on the card of one element: its name, its kind and where it lives. */
export default function ElementFace({ end, home, access, onOpen }: Props) {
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
        {access && <span>{t(`level.${access}`)}</span>}
      </span>
    </>
  );
}
