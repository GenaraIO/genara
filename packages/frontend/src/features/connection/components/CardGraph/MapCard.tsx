"use client";

import ConnectHandle from "@/features/graph/components/ConnectHandle";
import { pickInstead } from "@/features/graph/components/canvas";
import EditButton from "@/features/graph/components/EditButton";
import type { Way } from "@/features/graph/partners";
import { type EditTarget } from "@/features/graph/target";
import { memo } from "react";
import Link from "next/link";
import type { Node, NodeProps } from "@xyflow/react";
import { TriangleAlert } from "lucide-react";
import { useT } from "@/i18n";
import { ELEMENT_SIZE } from "@/features/graph/layout";
import type { MapNode } from "../../graph/map";
import { KindMark } from "@/features/graph/components/KindMark";
import ElementFace from "@/features/graph/components/ElementFace";
import styles from "@/features/graph/components/cards.module.scss";

const CARD_WIDTH = 190;
const SATELLITE_SIZE = { w: 150, h: 34 };
const MAX_SERVICES = 6;
const OPEN = { workload: "map.open", service: "map.openService", tool: "map.openTool" } as const;

/** A workload of one service carries its name; only several are listed. */
const cardHeight = (services: number): number => (services > 1 ? 74 + Math.min(services, MAX_SERVICES) * 20 : 62);

export function sizeOf(node: MapNode): { w: number; h: number } {
  if (node.kind === "satellite") return SATELLITE_SIZE;
  if (node.kind === "element") return ELEMENT_SIZE;
  return { w: CARD_WIDTH, h: cardHeight(node.kind === "workload" ? node.services.length : 1) };
}

export type MapCardNode = Node<{ node: MapNode; dimmed: boolean; active: boolean; href: string; edit?: EditTarget; /** The sides something can be connected on. */ ways: Way[]; /** Chosen for a flow. */ picked: boolean; onHover: (id: string | null) => void; onPick: (id: string) => void }, "card">;

/** A card leads to its node, and the pencil on it opens what it stands for. */
function MapCard({ id, data: { node, dimmed, active, href, edit, ways, picked, onHover, onPick } }: NodeProps<MapCardNode>) {
  const name = "end" in node ? node.end.label : node.name;
  return (
    <div className={styles.place} onClickCapture={(event) => pickInstead(event, () => onPick(id))} onMouseEnter={() => onHover(id)} onMouseLeave={() => onHover(null)} onFocus={() => onHover(id)} onBlur={() => onHover(null)}>
      <Card node={node} href={href} state={`${dimmed ? styles.dimmed : ""} ${active ? styles.cardActive : ""} ${picked ? styles.cardPicked : ""}`} />
      <EditButton target={edit} name={name} />
      {ways.map((way) => (
        <ConnectHandle key={way} way={way} name={name} />
      ))}
    </div>
  );
}

function Card({ node, href, state }: { node: MapNode; href: string; state: string }) {
  const t = useT("connection");

  if (node.kind === "satellite") {
    const open = t("map.openElement", { name: node.end.label });
    return (
      <Link href={href} draggable={false} className={`${styles.satellite} ${state} ${node.loose ? styles.cardAlone : ""}`} title={node.loose ? `${open}: ${t(`loose.${node.loose}`)}` : open}>
        <KindMark type={node.end.type} size={13} />
        <span className={styles.name}>{node.end.label}</span>
        {node.loose && <TriangleAlert size={13} className={styles.sign} aria-label={t(`loose.${node.loose}`)} />}
      </Link>
    );
  }
  if (node.kind === "element") {
    return (
      <Link href={href} draggable={false} aria-current={node.own ? "page" : undefined} className={`${styles.card} ${state} ${node.own ? styles.cardOwn : ""} ${node.loose ? styles.cardAlone : ""}`} aria-label={t("map.openElement", { name: node.end.label })}>
        <ElementFace end={node.end} home={node.home} access={node.access} loose={node.loose} />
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
    <Link href={href} draggable={false} className={`${styles.card} ${state} ${node.kind === "service" ? styles.cardOwn : ""} ${node.alone ? styles.cardAlone : ""}`} aria-label={`${t(OPEN[node.kind], { name: node.name })}: ${counts}`}>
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
