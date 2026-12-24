"use client";

import { useId, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { buildDetail, traceLinks, type DetailBox, type DetailRow } from "../../graph/detail";
import { collectFlows, flowNames, homeOf, isInFlow, isUnflowed, LINK_KINDS, linksOf, type End, type Graph, type Link as GraphLink, type Scope } from "../../graph/model";
import type { ConnectionGraph } from "../../useConnectionGraph";
import ConnectionCanvas, { LitFlow } from "../ConnectionCanvas/ConnectionCanvas";
import canvasStyles from "../ConnectionCanvas/ConnectionCanvas.module.scss";
import LinePanel from "../ConnectionCanvas/LinePanel";
import { PANEL_ASIDE } from "../ConnectionCanvas/Panel";
import { useGraphQuery } from "../ConnectionCanvas/useGraphQuery";
import { ArrowHeads, EndMark, EndName, kindClass, KindMark } from "../KindMark";
import styles from "./ServiceDetail.module.scss";

const LINE_COLORS = Object.fromEntries(LINK_KINDS.map((kind) => [kind, `var(--link-${kind})`]));

type Props = { data: ConnectionGraph; projectRef: ProjectRef; open: Scope };

/** One service or external tool on its own: who calls which of its elements, and what they use. */
export default function ServiceDetail({ data: { graph, links }, projectRef, open }: Props) {
  const t = useT("connection");
  const router = useRouter();
  const marker = useId();
  // Both are in the address: a line of the graph leads straight to the element, and a flow stays lit on the way down.
  const [chosenKey, choose] = useGraphQuery("element");
  const [flowId, chooseFlow] = useGraphQuery("flow");
  const [query, setQuery] = useState("");
  const [lineKey, setLineKey] = useState<string | null>(null);
  const [unfolded, setUnfolded] = useState(false);
  const [arrival, setArrival] = useState(chosenKey);

  const own = useMemo(() => linksOf(graph, links, open), [graph, links, open]);
  const flows = useMemo(() => collectFlows(own), [own]);
  const flow = flows.find((entry) => entry.id === flowId);
  const chosen = open.services.flatMap((service) => service.elements).find((end) => end.key === chosenKey);
  const isUnused = chosen !== undefined && !own.some((link) => link.from.key === chosen.key || link.to.key === chosen.key);
  const needle = query.trim().toLowerCase();
  // What is looked for may be among the folded ones.
  const showUnused = unfolded || isUnused || needle !== "";
  const detail = useMemo(() => buildDetail(graph, links, open, showUnused), [graph, links, open, showUnused]);

  const line = detail.lines.find((entry) => entry.key === lineKey);
  const lineFlow = flow && line?.links.some((link) => isInFlow(link, flow.id)) ? flow : undefined;
  const lit = useMemo(() => {
    if (line && !lineFlow) return new Set(line.links);
    if (chosen) return traceLinks(graph, links, open, chosen.key);
    if (needle && !line) return new Set(detail.rows.filter((row) => matches(row, needle)).flatMap((row) => row.links));
    return flow ? new Set(own.filter((link) => isInFlow(link, flow.id))) : undefined;
  }, [graph, links, own, open, chosen, needle, detail, flow, line, lineFlow]);
  const isDimmed = (row: DetailRow) => lit !== undefined && row.key !== chosen?.key && !(needle && !chosen && !line && matches(row, needle)) && !row.links.some((link) => lit.has(link));

  // The row to bring into view: the first one found, the one a link led to, or the first of the flow. A click moves nothing.
  const ownRows = detail.rows.filter((row) => row.side === "own");
  const wanted = needle ? ownRows.find((row) => matches(row, needle)) : (ownRows.find((row) => row.key === arrival) ?? (flow && ownRows.find((row) => row.links.some((link) => isInFlow(link, flow.id)))));

  const kinds = LINK_KINDS.filter((kind) => detail.lines.some((line) => line.kind === kind));
  const boxTitle = (box: DetailBox) => ("name" in box ? box.name : box.type === "endpoint" || box.type === "function" ? t(`kind.${box.type}`) : t(`detail.group.${box.type}`));
  const step = (nodeId: string, element?: string) => ROUTES.projectConnectionNode(projectRef, nodeId, { element, flow: flow?.id });

  const follow = (row: DetailRow) => {
    if (row.side === "own") {
      setLineKey(null);
      return choose(row.key === chosen?.key ? undefined : row.key);
    }
    const target = row.far[0] ?? row.end;
    const home = homeOf(target);
    router.push(home !== undefined ? step(home, target.key) : ROUTES.projectAccess(projectRef, { by: row.side === "out" ? "receiver" : "caller", of: row.end.key }));
  };

  const nameOf = (end: End) => graph.services.find((service) => service.id === end.serviceId)?.name ?? end.label;
  const openLine = (key: string | null) => {
    choose();
    setArrival(undefined);
    setLineKey(key === lineKey ? null : key);
  };
  const openElement = (end: End) => {
    const home = homeOf(end);
    if (home !== undefined && home !== open.id) return router.push(step(home, end.key));
    setLineKey(null);
    choose(end.key);
  };

  return (
    <ConnectionCanvas
      label={t("detail.label", { name: open.name })}
      trail={{ above: [{ id: "whole", name: t("detail.back"), href: ROUTES.projectConnections(projectRef, flow?.id) }, ...(open.parent ? [{ ...open.parent, href: step(open.parent.id) }] : [])], name: open.name }}
      size={detail}
      aside={line ? PANEL_ASIDE : 0}
      list={{ at: wanted?.y }}
      onPaneClick={() => openLine(null)}
      search={{
        value: query,
        onChange: (value) => {
          setQuery(value);
          openLine(null);
        },
        placeholder: t("detail.search"),
      }}
      tools={flow && <LitFlow name={flow.name} onClear={() => chooseFlow()} />}
      legend={kinds.map((kind) => (
        <span key={kind} className={`${kindClass(kind)} ${kind === "event" ? canvasStyles.legendDashed : ""}`}>
          {t(`link.${kind}`)}
        </span>
      ))}
      over={
        <>
          {chosen && <Facts graph={graph} links={links} end={chosen} editHref={ROUTES.projectAccess(projectRef, { of: chosen.key })} />}
          {line && (
            <LinePanel
              projectRef={projectRef}
              title={t("map.pair", { a: nameOf(line.links[0]!.from), b: nameOf(line.links[0]!.to) })}
              directions={[{ label: t("pair.behind"), links: line.links }]}
              flowId={flow?.id}
              onFlow={chooseFlow}
              onOpen={openElement}
              onClose={() => openLine(null)}
            />
          )}
        </>
      }>
      <div className={styles.plan} style={{ width: detail.width, height: detail.height }}>
        {(["in", "own", "out"] as const).map((side) => (
          <h3 key={side} style={{ left: detail.columns[side] }}>
            {t(side !== "own" ? `detail.${side}` : open.kind === "tool" ? "map.tool" : "detail.service")}
          </h3>
        ))}
        {detail.boxes.map((box) => (
          <div key={box.key} className={`${styles.box} ${box.side === "own" ? styles.boxOwn : ""}`} style={{ left: box.x, top: box.y, width: box.w, height: box.h }}>
            <span className={styles.boxTitle}>
              <KindMark type={box.type} size={13} />
              {"name" in box && box.nodeId ? <Link href={step(box.nodeId)}>{box.name}</Link> : <span>{boxTitle(box)}</span>}
            </span>
          </div>
        ))}
        <svg className={styles.lines} aria-hidden>
          <ArrowHeads id={marker} colors={LINE_COLORS} />
          {detail.lines.map((entry) => {
            const on = !lit || entry.links.some((link) => lit.has(link));
            return (
              <path
                key={entry.key}
                d={entry.path}
                className={on ? (lit ? styles.lineLit : undefined) : styles.lineDimmed}
                stroke={LINE_COLORS[entry.kind]}
                strokeDasharray={entry.kind === "event" ? "6 5" : undefined}
                markerEnd={`url(#${marker}-${entry.kind})`}
              />
            );
          })}
          {detail.lines.map((entry) => (
            <path key={entry.key} d={entry.path} className={styles.hit} data-line={entry.key} onClick={() => openLine(entry.key)} />
          ))}
        </svg>
        {detail.rows.map((row) => (
          <Row key={row.key} row={row} chosen={row.side === "own" && row.key === chosen?.key} dimmed={isDimmed(row)} lit={lit} onOpen={() => follow(row)} />
        ))}
        {detail.fold && (
          <button
            type="button"
            className={`${styles.row} ${styles.fold}`}
            style={{ left: detail.fold.x, top: detail.fold.y, width: detail.fold.w, height: detail.fold.h }}
            aria-expanded={detail.fold.open}
            onClick={() => setUnfolded(!detail.fold!.open)}>
            <ChevronRight size={13} aria-hidden />
            {t("detail.unusedCount", { count: detail.fold.count })}
          </button>
        )}
      </div>
    </ConnectionCanvas>
  );
}

const matches = (row: DetailRow, needle: string) => [row.end, ...row.far].some((end) => end.label.toLowerCase().includes(needle));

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
      onClick={onOpen}>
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
