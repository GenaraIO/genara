"use client";

import ConnectHandle from "@/features/graph/components/ConnectHandle";
import { pickInstead } from "@/features/graph/components/canvas";
import EditButton from "@/features/graph/components/EditButton";
import { hasWay, type Way } from "@/features/graph/partners";
import { targetOf, type EditTarget } from "@/features/graph/target";
import { memo } from "react";
import Link from "next/link";
import type { Node, NodeProps } from "@xyflow/react";
import { ChevronRight } from "lucide-react";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import type { DetailBox, DetailRow } from "../../graph/detail";
import type { UnfinishedReason } from "@genara-io/model";
import type { LooseEnds } from "@/features/graph/loose";
import { isUnflowed } from "@/features/graph/model";
import { EndMark, EndName, KindMark } from "@/features/graph/components/KindMark";
import styles from "./ServiceDetail.module.scss";

export type DetailCardNode = Node<
  { box: DetailBox; projectRef: ProjectRef; flowId?: string; loose: LooseEnds; /** What the name of the box stands for. */ edit?: EditTarget; isDimmed: (row: DetailRow) => boolean; /** What is chosen for a flow. */ picked: ReadonlySet<string>; onPick: (id: string) => void; onHover: (row: DetailRow | null) => void; onFold: () => void },
  "card"
>;

const WAYS: Way[] = ["in", "out"];

/** One box of the picture: a service, a tool or the elements of one kind, with a row for each element that talks. */
function DetailCard({ data: { box, projectRef, flowId, loose, edit, isDimmed, picked, onPick, onHover, onFold } }: NodeProps<DetailCardNode>) {
  const t = useT("connection");
  const { head, fold } = box;
  const place = { left: box.gutter, right: 6 };
  return (
    <div className={`${styles.box} ${box.side === "own" ? styles.boxOwn : ""} ${"nodeId" in head && head.nodeId && picked.has(head.nodeId) ? styles.boxPicked : ""}`}>
      <span className={styles.boxTitle}>
        <KindMark type={head.type} size={13} />
        {!("name" in head) ? (
          <span>{head.type === "endpoint" || head.type === "function" ? t(`kind.${head.type}`) : t(`detail.group.${head.type}`)}</span>
        ) : head.nodeId ? (
          <Link href={ROUTES.projectConnectionNode(projectRef, head.nodeId, flowId)} draggable={false} onClickCapture={(event) => pickInstead(event, () => onPick(head.nodeId!))}>
            {head.name}
          </Link>
        ) : (
          <span>{head.name}</span>
        )}
        {"name" in head && <EditButton target={edit} name={head.name} />}
      </span>
      {box.rows.map((row) => (
        <Row key={row.key} row={row} loose={loose.get(row.end.key)} href={ROUTES.projectConnectionNode(projectRef, row.end.key, flowId)} style={{ ...place, top: row.y, height: row.h }} dimmed={isDimmed(row)} picked={picked.has(row.end.key)} onPick={onPick} onHover={onHover} />
      ))}
      {fold && (
        <button type="button" className={`${styles.row} ${styles.fold}`} style={{ ...place, top: fold.y, height: fold.h }} aria-expanded={fold.open} onClick={onFold}>
          <ChevronRight size={13} aria-hidden />
          {t("detail.unusedCount", { count: fold.count })}
        </button>
      )}
    </div>
  );
}

type RowProps = { row: DetailRow; loose?: UnfinishedReason; href: string; style: React.CSSProperties; dimmed: boolean; picked: boolean; onPick: (id: string) => void; onHover: (row: DetailRow | null) => void };

function Row({ row, loose, href, style, dimmed, picked, onPick, onHover }: RowProps) {
  const t = useT("connection");
  const names = row.far.map((end) => end.label).join(", ");
  const unused = row.side === "own" && row.links.length === 0;
  const unflowed = row.side !== "own" && isUnflowed(row.links.flatMap((link) => link.edges));
  const levels = row.end.type === "database" ? row.links.flatMap((link) => link.edges.map((edge) => edge.access)) : [];
  const tag = loose ? t(`loose.${loose}`) : unflowed ? t("list.unflowed") : levels.length > 0 ? t(levels.includes("readwrite") ? "level.readwrite" : "level.read") : "";
  return (
    <div className={styles.rowPlace} style={style} data-row={row.end.key}>
      <Link
        href={href}
        draggable={false}
        className={[styles.row, dimmed ? styles.rowDimmed : "", unused ? styles.rowUnused : "", picked ? styles.rowPicked : ""].join(" ")}
        onClickCapture={(event) => pickInstead(event, () => onPick(row.end.key))}
        onMouseEnter={() => onHover(row)}
        onMouseLeave={() => onHover(null)}
        onFocus={() => onHover(row)}
        onBlur={() => onHover(null)}>
        <span className={row.end.type === "endpoint" ? styles.markMethod : styles.mark}>
          <EndMark end={row.end} />
        </span>
        <span className={styles.rowNames}>
          {row.end.ref.type === "externalTool" && !row.end.ref.endpointKey ? <span title={row.end.label}>{t("detail.wholeTool")}</span> : <EndName end={row.end} own />}
          {names && (
            <span className={styles.rowFar} title={names}>
              {t(row.side === "in" ? "detail.sentBy" : "detail.starts", { names })}
            </span>
          )}
        </span>
        {tag && <span className={loose || unflowed ? styles.warning : styles.tag}>{tag}</span>}
      </Link>
      <EditButton target={targetOf(row.end)} name={row.end.label} />
      {WAYS.map((way) => hasWay([row.end], way) && <ConnectHandle key={way} way={way} name={row.end.label} row={row.end.key} />)}
    </div>
  );
}

export default memo(DetailCard);
