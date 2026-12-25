"use client";

import { memo } from "react";
import type { NodeProps } from "@xyflow/react";
import { TriangleAlert } from "lucide-react";
import cards from "@/features/graph/components/cards.module.scss";
import ConnectHandle from "@/features/graph/components/ConnectHandle";
import EditButton, { useEdit } from "@/features/graph/components/EditButton";
import ElementFace from "@/features/graph/components/ElementFace";
import { KindMark } from "@/features/graph/components/KindMark";
import { hasWay } from "@/features/graph/partners";
import { targetOf } from "@/features/graph/target";
import { useT } from "@/i18n";
import type { FlowNode as FlowNodeType } from "../../canvas";
import styles from "./FlowCanvas.module.scss";

/** The card of the connections graph, with a plus on each side something can be connected on: a line starts on the right and ends on the left. */
function FlowNode({ data: { end, home, missing }, selected }: NodeProps<FlowNodeType>) {
  const t = useT("flow");
  const edit = useEdit();
  const target = missing ? undefined : targetOf(end);
  return (
    <div className={[cards.card, styles.card, selected ? styles.cardSelected : "", missing ? styles.cardMissing : ""].join(" ")}>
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
      {(["in", "out"] as const).map((way) => hasWay([end], way) && <ConnectHandle key={way} way={way} name={missing ? undefined : end.label} />)}
    </div>
  );
}

export default memo(FlowNode);
