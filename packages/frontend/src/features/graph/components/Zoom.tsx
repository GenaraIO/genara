"use client";

import { useViewport, type Edge, type Node, type ReactFlowInstance } from "@xyflow/react";
import { useT } from "@/i18n";
import SelectHint from "./SelectHint";
import styles from "./canvas.module.scss";

type Props<N extends Node, E extends Edge> = { flow: ReactFlowInstance<N, E> | null; onFit: () => void; onArrange?: () => void; /** How many cards are chosen; absent where none can be. */ chosen?: number };

/** The bar at the lower left: closer, further, everything, and every card back in its place. */
export default function Zoom<N extends Node, E extends Edge>({ flow, onFit, onArrange, chosen }: Props<N, E>) {
  const t = useT("connection");
  const { zoom } = useViewport();
  return (
    <div className={`${styles.zoom} nopan`}>
      <button type="button" aria-label={t("map.zoomOut")} onClick={() => void flow?.zoomOut({ duration: 120 })}>
        −
      </button>
      <span>{Math.round(zoom * 100)}%</span>
      <button type="button" aria-label={t("map.zoomIn")} onClick={() => void flow?.zoomIn({ duration: 120 })}>
        +
      </button>
      <button type="button" onClick={onFit}>
        {t("map.fit")}
      </button>
      {onArrange && (
        <button type="button" title={t("map.arrangeHint")} onClick={onArrange}>
          {t("map.arrange")}
        </button>
      )}
      {chosen !== undefined && <SelectHint count={chosen} />}
    </div>
  );
}
