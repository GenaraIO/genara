"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft } from "lucide-react";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { buildDetail, traceLinks, type DetailBox, type DetailRow } from "../../graph/detail";
import { flowNames, isUnflowed, LINK_KINDS, nodeLookup, type End, type Graph, type Link as GraphLink } from "../../graph/model";
import { useConnectionGraph, type ConnectionGraph } from "../../useConnectionGraph";
import GraphState from "../ConnectionsFrame/GraphState";
import { ArrowHeads, EndMark, EndName, kindClass, KindMark } from "../KindMark";
import styles from "./WorkloadDetail.module.scss";

const LINE_COLORS = Object.fromEntries(LINK_KINDS.map((kind) => [kind, `var(--link-${kind})`]));

type Props = { projectId: string; projectRef: ProjectRef; workloadId: string };

/** One workload or external tool from the inside: who calls which of its elements, and what they use. */
export default function WorkloadDetail({ projectId, projectRef, workloadId }: Props) {
  const t = useT("connection");
  const { data, isError } = useConnectionGraph(projectId);
  if (!data) return <GraphState isError={isError} />;
  const node = [...data.graph.workloads, ...data.graph.tools].find((entry) => entry.id === workloadId);
  return (
    <div className={styles.frame}>
      <header className={styles.head}>
        <Link href={ROUTES.projectConnections(projectRef)} className={styles.back}>
          <ArrowLeft size={14} aria-hidden />
          {t("detail.back")}
        </Link>
        {node && <h2>{node.name}</h2>}
      </header>
      {node ? <Inside data={data} projectRef={projectRef} workloadId={workloadId} /> : <p className={styles.gone}>{t("detail.gone")}</p>}
    </div>
  );
}

function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const box = ref.current;
    if (!box) return;
    const observer = new ResizeObserver(() => setWidth(box.clientWidth));
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

function Inside({ data, projectRef, workloadId }: { data: ConnectionGraph; projectRef: ProjectRef; workloadId: string }) {
  const t = useT("connection");
  const router = useRouter();
  const searchParams = useSearchParams();
  const marker = useId();
  const { ref, width } = useWidth();
  const { graph, links } = data;
  const isTool = graph.tools.some((tool) => tool.id === workloadId);
  const detail = useMemo(() => buildDetail(graph, links, workloadId, width), [graph, links, workloadId, width]);
  // The chosen element is in the address, so a line of the graph can lead straight to it.
  const chosenKey = searchParams.get("element");
  const chosen = detail.rows.find((row) => row.side === "own" && row.key === chosenKey)?.end;
  const lit = useMemo(() => (chosen ? traceLinks(graph, links, workloadId, chosen.key) : undefined), [graph, links, workloadId, chosen]);
  const choose = (key?: string) => window.history.replaceState(null, "", key ? `?element=${encodeURIComponent(key)}` : window.location.pathname);

  const kinds = LINK_KINDS.filter((kind) => detail.lines.some((line) => line.kind === kind));
  const boxTitle = (box: DetailBox) => ("name" in box ? box.name : box.type === "endpoint" || box.type === "function" ? t(`kind.${box.type}`) : t(`detail.group.${box.type}`));

  const open = (row: DetailRow) => {
    if (row.side === "own") return choose(row.key === chosen?.key ? undefined : row.key);
    const target = row.far[0] ?? row.end;
    const other = nodeLookup(graph)(target);
    if (other !== undefined) return router.push(ROUTES.projectWorkloadConnections(projectRef, other, target.key));
    router.push(ROUTES.projectAccess(projectRef, { by: row.side === "out" ? "receiver" : "caller", of: row.end.key }));
  };

  return (
    <>
      <div className={styles.legend}>
        {kinds.map((kind) => (
          <span key={kind} className={`${kindClass(kind)} ${kind === "event" ? styles.legendDashed : ""}`}>
            {t(`link.${kind}`)}
          </span>
        ))}
      </div>
      <div className={styles.scroll} ref={ref} onClick={() => chosen && choose()}>
        <div className={styles.plan} style={{ width: detail.width, height: Math.max(detail.height + (chosen ? 90 : 20), 200) }}>
          {(["in", "own", "out"] as const).map((side) => (
            <h3 key={side} style={{ left: detail.columns[side] }}>
              {t(side === "own" && isTool ? "map.tool" : `detail.${side}`)}
            </h3>
          ))}
          {detail.boxes.map((box) => (
            <div key={box.key} className={`${styles.box} ${box.side === "own" ? styles.boxOwn : ""}`} style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
              <span className={styles.boxTitle}>
                <KindMark type={box.type} size={13} />
                {"name" in box && box.nodeId ? (
                  <Link href={ROUTES.projectWorkloadConnections(projectRef, box.nodeId)} onClick={(event) => event.stopPropagation()}>
                    {box.name}
                  </Link>
                ) : (
                  <span>{boxTitle(box)}</span>
                )}
              </span>
            </div>
          ))}
          <svg className={styles.lines} aria-hidden>
            <ArrowHeads id={marker} colors={LINE_COLORS} />
            {detail.lines.map((line) => {
              const on = !lit || line.links.some((link) => lit.has(link));
              return (
                <path
                  key={line.key}
                  d={line.path}
                  className={on ? (lit ? styles.lineLit : undefined) : styles.lineDimmed}
                  stroke={LINE_COLORS[line.kind]}
                  strokeDasharray={line.kind === "event" ? "6 5" : undefined}
                  markerEnd={`url(#${marker}-${line.kind})`}
                />
              );
            })}
          </svg>
          {detail.rows.map((row) => (
            <Row key={row.key} row={row} chosen={row.side === "own" && row.key === chosen?.key} dimmed={lit !== undefined && row.key !== chosen?.key && !row.links.some((link) => lit.has(link))} lit={lit} onOpen={() => open(row)} />
          ))}
        </div>
      </div>
      {chosen && <Facts graph={graph} links={links} end={chosen} editHref={ROUTES.projectAccess(projectRef, { of: chosen.key })} />}
    </>
  );
}

function Row({ row, chosen, dimmed, lit, onOpen }: { row: DetailRow; chosen: boolean; dimmed: boolean; lit?: ReadonlySet<GraphLink>; onOpen: () => void }) {
  const t = useT("connection");
  const names = row.far.map((end) => end.label).join(", ");
  const unused = row.side === "own" && row.links.length === 0;
  const unflowed = row.side !== "own" && isUnflowed(row.links.flatMap((link) => link.edges));
  // With an element chosen, the level is what follows from it, not what the whole workload may do.
  const levels = row.end.type === "database" ? row.links.filter((link) => !lit || dimmed || lit.has(link)).flatMap((link) => link.edges.map((edge) => edge.access)) : [];
  const tag = unused ? t("detail.unused") : unflowed ? t("list.unflowed") : levels.length > 0 ? t(levels.includes("readwrite") ? "level.readwrite" : "level.read") : "";
  return (
    <button
      type="button"
      className={[styles.row, chosen ? styles.rowChosen : "", dimmed ? styles.rowDimmed : "", unused ? styles.rowUnused : ""].join(" ")}
      style={{ left: row.x, top: row.y, width: row.w, height: row.h }}
      aria-pressed={row.side === "own" ? chosen : undefined}
      onClick={(event) => {
        event.stopPropagation();
        onOpen();
      }}>
      <span className={row.end.type === "endpoint" ? styles.markMethod : styles.mark}>
        <EndMark end={row.end} />
      </span>
      <span className={styles.rowNames}>
        {row.end.ref.type === "externalTool" ? <span title={row.end.label}>{row.end.ref.endpointKey ?? t("detail.wholeTool")}</span> : <EndName end={row.end} />}
        {names && (
          <span className={styles.rowFar} title={names}>
            {t(row.side === "in" ? "detail.sentBy" : "detail.starts", { names })}
          </span>
        )}
      </span>
      {tag && <span className={unflowed && !unused ? styles.warning : styles.tag}>{tag}</span>}
    </button>
  );
}

const uniqueNames = (ends: End[]) => [...new Set(ends.map((end) => end.label))].join(", ");

function Facts({ graph, links, end, editHref }: { graph: Graph; links: GraphLink[]; end: End; editHref: string }) {
  const t = useT("connection");
  const calledBy = links.filter((link) => link.to.key === end.key);
  const uses = links.filter((link) => link.from.key === end.key);
  const flows = flowNames([...calledBy, ...uses].flatMap((link) => link.edges)).join(", ");
  const service = graph.services.find((entry) => entry.id === end.serviceId)?.name ?? "";
  const facts = [
    { label: t("detail.calledBy"), text: uniqueNames(calledBy.map((link) => link.via ?? link.from)) || t("detail.nobody") },
    { label: t("detail.uses"), text: uniqueNames(uses.map((link) => link.via ?? link.to)) || t("detail.nothing") },
    { label: t("detail.flows"), text: flows || t("detail.none"), warning: flows === "" && calledBy.length + uses.length > 0 },
  ];
  return (
    <div className={styles.facts} role="status">
      <span>
        <strong>{end.label}</strong>
        {service ? t("detail.of", { kind: t(`kind.${end.type}`), service }) : t("map.tool")}
      </span>
      {facts.map((fact) => (
        <span key={fact.label} className={styles.fact}>
          {fact.label}
          <span className={fact.warning ? styles.warning : undefined} title={fact.text}>
            {fact.text}
          </span>
        </span>
      ))}
      <Link href={editHref} className="cta-button small-button">
        {t("detail.edit")}
      </Link>
    </div>
  );
}
