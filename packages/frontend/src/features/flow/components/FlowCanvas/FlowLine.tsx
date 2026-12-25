"use client";

import { memo } from "react";
import { EdgeLabelRenderer, type EdgeProps } from "@xyflow/react";
import cards from "@/features/connection/components/CardGraph/CardGraph.module.scss";
import { kindClass, LINK_COLORS } from "@/features/connection/components/KindMark";
import { useT } from "@/i18n";
import type { FlowEdge } from "../../canvas";
import styles from "./FlowCanvas.module.scss";

export const LINE_HEADS = "flow-line";
export const LINE_COLORS: Record<string, string> = { ...LINK_COLORS, lit: "var(--accent-primary)" };

/** A line of the connections graph: in the colour of its way to call, dashed for an event, dotted until saving creates its connection. */
function FlowLine({ data, selected }: EdgeProps<FlowEdge>) {
  const t = useT("flow");
  if (!data?.route) return null;
  const { kind, connection, access, route, flipped, look } = data;
  const lit = selected || look === "lit";
  const head = `url(#${LINE_HEADS}-${lit ? "lit" : kind})`;
  const dimmed = look === "dimmed" && !selected;
  return (
    <>
      <path
        d={route.path}
        className={`${cards.line} ${dimmed ? cards.lineDimmed : ""}`}
        style={{ stroke: LINE_COLORS[lit ? "lit" : kind] }}
        strokeWidth={lit ? 2 : 1.6}
        strokeDasharray={!connection ? "2 5" : kind === "event" ? "6 5" : undefined}
        strokeLinecap={connection ? undefined : "round"}
        markerEnd={flipped ? undefined : head}
        markerStart={flipped ? head : undefined}
      />
      <path d={route.path} className={cards.hit} />
      {access && (
        <EdgeLabelRenderer>
          <span className={`${cards.pill} ${styles.sign} ${dimmed ? cards.dimmed : ""}`} style={{ transform: `translate(-50%, -50%) translate(${route.label.x}px, ${route.label.y}px)` }}>
            <span className={`${cards.part} ${kindClass(kind)}`}>{t(`edge.${access}`)}</span>
          </span>
        </EdgeLabelRenderer>
      )}
    </>
  );
}

export default memo(FlowLine);
