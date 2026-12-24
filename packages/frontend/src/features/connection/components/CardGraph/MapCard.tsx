"use client";

import { memo } from "react";
import Link from "next/link";
import type { Node, NodeProps } from "@xyflow/react";
import { TriangleAlert } from "lucide-react";
import { useT } from "@/i18n";
import type { MapNode } from "../../graph/map";
import { EndMark, EndName, KindMark } from "../KindMark";
import styles from "./CardGraph.module.scss";

const CARD_WIDTH = 190;
const SATELLITE_SIZE = { w: 150, h: 34 };
const ELEMENT_SIZE = { w: 236, h: 56 };
const MAX_SERVICES = 6;
const OPEN = { workload: "map.open", service: "map.openService", tool: "map.openTool" } as const;

/** A workload of one service carries its name; only several are listed. */
const cardHeight = (services: number): number => (services > 1 ? 74 + Math.min(services, MAX_SERVICES) * 20 : 62);

export function sizeOf(node: MapNode): { w: number; h: number } {
  if (node.kind === "satellite") return SATELLITE_SIZE;
  if (node.kind === "element") return ELEMENT_SIZE;
  return { w: CARD_WIDTH, h: cardHeight(node.kind === "workload" ? node.services.length : 1) };
}

export type MapCardNode = Node<{ node: MapNode; dimmed: boolean; active: boolean; href: string; onHover: (id: string | null) => void }, "card">;

function MapCard({ id, data: { node, dimmed, active, href, onHover } }: NodeProps<MapCardNode>) {
  const t = useT("connection");
  const hover = { onMouseEnter: () => onHover(id), onMouseLeave: () => onHover(null), onFocus: () => onHover(id), onBlur: () => onHover(null) };
  const state = `${dimmed ? styles.dimmed : ""} ${active ? styles.cardActive : ""}`;

  if (node.kind === "satellite") {
    return (
      <Link href={href} draggable={false} className={`${styles.satellite} ${state}`} title={t("map.openElement", { name: node.end.label })} {...hover}>
        <KindMark type={node.end.type} size={13} />
        <span className={styles.name}>{node.end.label}</span>
      </Link>
    );
  }
  if (node.kind === "element") {
    return (
      <Link href={href} draggable={false} aria-current={node.own ? "page" : undefined} className={`${styles.card} ${state} ${node.own ? styles.cardOwn : ""}`} aria-label={t("map.openElement", { name: node.end.label })} {...hover}>
        <span className={styles.cardName}>
          <EndMark end={node.end} size={14} />
          <EndName end={node.end} own />
        </span>
        <span className={styles.cardCounts}>
          <span className={styles.name}>{[t(`kind.${node.end.type}`), node.home].filter(Boolean).join(" · ")}</span>
          {node.access && <span>{t(`level.${node.access}`)}</span>}
        </span>
      </Link>
    );
  }
  const workloadCounts = (endpoints: number, functions: number) =>
    [endpoints > 0 ? t("count.endpoints", { count: endpoints }) : "", functions > 0 ? t("count.functions", { count: functions }) : ""].filter(Boolean).join(" · ") || t("count.nothing");
  const toolCounts = (operations: number) => (operations > 0 ? t("count.operations", { count: operations }) : t("map.tool"));
  const counts = node.kind === "tool" ? toolCounts(node.operations) : workloadCounts(node.endpoints, node.functions);
  const services = node.kind === "workload" ? node.services : [];
  const listed = services.length > MAX_SERVICES ? services.slice(0, MAX_SERVICES - 1) : services;
  return (
    <Link href={href} draggable={false} className={`${styles.card} ${state} ${node.kind === "service" ? styles.cardOwn : ""} ${node.alone ? styles.cardAlone : ""}`} aria-label={`${t(OPEN[node.kind], { name: node.name })}: ${counts}`} {...hover}>
      <span className={styles.cardName} title={node.name}>
        {node.kind !== "workload" && <KindMark type={node.kind === "tool" ? "externalTool" : "service"} size={14} />}
        <span className={styles.name}>{node.name}</span>
        {node.alone && <TriangleAlert size={13} aria-hidden />}
      </span>
      {services.length > 1 && (
        <span className={styles.services}>
          {listed.map((service) => (
            <span key={service}>
              <KindMark type="service" size={12} />
              <span className={styles.name}>{service}</span>
            </span>
          ))}
          {listed.length < services.length && <span className={styles.more}>{t("map.more", { count: services.length - listed.length })}</span>}
        </span>
      )}
      <span className={styles.cardCounts}>{node.alone ? t("map.alone") : counts}</span>
    </Link>
  );
}

export default memo(MapCard);
