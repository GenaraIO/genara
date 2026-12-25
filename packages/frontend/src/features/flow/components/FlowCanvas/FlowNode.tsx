"use client";

import EditButton from "@/features/graph/components/EditButton";
import { targetOf } from "@/features/graph/target";
import { useEdit } from "@/features/graph/components/EditButton";
import { memo } from "react";
import { Handle, Position, type NodeProps } from "@xyflow/react";
import { TriangleAlert } from "lucide-react";
import cards from "@/features/graph/components/cards.module.scss";
import ElementFace from "@/features/graph/components/ElementFace";
import { KindMark } from "@/features/graph/components/KindMark";
import { useT } from "@/i18n";
import type { FlowNode as FlowNodeType } from "../../canvas";
import styles from "./FlowCanvas.module.scss";

/** The card of the connections graph with a handle on each side: a line starts on the right and ends on the left. */
function FlowNode({ data: { end, home, missing }, selected }: NodeProps<FlowNodeType>) {
  const t = useT("flow");
  const edit = useEdit();
  const target = missing ? undefined : targetOf(end);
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
        <ElementFace end={end} home={home} onOpen={edit && target && (() => edit(target))} />
      )}
      <EditButton target={target} name={end.label} />
      <Handle type="source" position={Position.Right} className={styles.handle} />
    </div>
  );
}

export default memo(FlowNode);
