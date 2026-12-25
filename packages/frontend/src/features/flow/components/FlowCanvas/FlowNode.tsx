"use client";

import { memo, useContext } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { TriangleAlert } from "lucide-react";
import cards from "@/features/connection/components/CardGraph/CardGraph.module.scss";
import ElementFace from "@/features/connection/components/CardGraph/ElementFace";
import { KindMark } from "@/features/connection/components/KindMark";
import { useT } from "@/i18n";
import type { FlowNode as FlowNodeType } from "../../canvas";
import { NodeOpenContext } from "./nodeOpen";
import styles from "./FlowCanvas.module.scss";

// Kinds that have somewhere to go.
const OPENABLE = new Set(["endpoint", "event", "function", "database", "externalTool"]);

/** The card of the connections graph with a handle on each side: a line starts on the right and ends on the left. */
function FlowNode({ data: { end, home, missing }, selected }: NodeProps<FlowNodeType>) {
  const t = useT("flow");
  const openNode = useContext(NodeOpenContext);
  const open = openNode && OPENABLE.has(end.type) ? () => openNode(end) : undefined;
  return (
    <div className={[cards.card, styles.card, selected ? styles.cardSelected : "", missing ? styles.cardMissing : ""].join(" ")}>
      <Handle type="target" position={Position.Left} className={styles.handle} />
      {missing ? (
        <>
          <span className={cards.cardName}>
            <KindMark type={end.type} />
            <span className={cards.name}>{t(`missing.${end.type}`)}</span>
            <TriangleAlert size={13} aria-hidden />
          </span>
          <span className={cards.cardCounts}>{t("missing.gone")}</span>
        </>
      ) : (
        <ElementFace end={end} home={home} onOpen={open} />
      )}
      <Handle type="source" position={Position.Right} className={styles.handle} />
    </div>
  );
}

export default memo(FlowNode);
