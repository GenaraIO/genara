"use client";

import { memo } from "react";
import Link from "next/link";
import type { Node, NodeProps } from "@xyflow/react";
import { TriangleAlert } from "lucide-react";
import { useT } from "@/i18n";
import type { MapNode } from "../../graph/map";
import { KindMark } from "../KindMark";
import styles from "./WorkloadGraph.module.scss";

export const CARD_WIDTH = 190;
export const SATELLITE_SIZE = { w: 150, h: 34 };
const MAX_SERVICES = 6;

/** A workload of one service carries its name; only several are listed. */
export const cardHeight = (services: number): number => (services > 1 ? 74 + Math.min(services, MAX_SERVICES) * 20 : 62);

export type MapCardNode = Node<{ node: MapNode; dimmed: boolean; active: boolean; href: string; onHover: (id: string | null) => void }, "card">;

function MapCard({ id, data: { node, dimmed, active, href, onHover } }: NodeProps<MapCardNode>) {
  const t = useT("connection");
  const hover = { onMouseEnter: () => onHover(id), onMouseLeave: () => onHover(null), onFocus: () => onHover(id), onBlur: () => onHover(null) };
  const state = `${dimmed ? styles.dimmed : ""} ${active ? styles.cardActive : ""}`;

  if (node.kind === "satellite") {
    return (
      <Link href={href} draggable={false} className={`${styles.satellite} ${state}`} title={t("map.access", { name: node.end.label })} {...hover}>
        <KindMark type={node.end.type} size={13} />
        <span className={styles.name}>{node.end.label}</span>
      </Link>
    );
  }
  const counts =
    [node.endpoints > 0 ? t("count.endpoints", { count: node.endpoints }) : "", node.functions > 0 ? t("count.functions", { count: node.functions }) : ""].filter(Boolean).join(" · ") || t("count.nothing");
  const listed = node.services.length > MAX_SERVICES ? node.services.slice(0, MAX_SERVICES - 1) : node.services;
  return (
    <Link href={href} draggable={false} className={`${styles.card} ${state} ${node.alone ? styles.cardAlone : ""}`} aria-label={`${t("map.open", { name: node.name })}: ${counts}`} {...hover}>
      <span className={styles.cardName} title={node.name}>
        <span className={styles.name}>{node.name}</span>
        {node.alone && <TriangleAlert size={13} aria-hidden />}
      </span>
      {node.services.length > 1 && (
        <span className={styles.services}>
          {listed.map((service) => (
            <span key={service}>
              <KindMark type="service" size={12} />
              <span className={styles.name}>{service}</span>
            </span>
          ))}
          {listed.length < node.services.length && <span className={styles.more}>{t("map.more", { count: node.services.length - listed.length })}</span>}
        </span>
      )}
      <span className={styles.cardCounts}>{node.alone ? t("map.alone") : counts}</span>
    </Link>
  );
}

export default memo(MapCard);
