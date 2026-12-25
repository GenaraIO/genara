"use client";

import EditButton from "@/features/graph/components/EditButton";
import { targetOfNode } from "@/features/graph/target";
import { serviceKey } from "@/features/graph/model";
import LegendKind from "@/features/graph/components/LegendKind";
import { useCallback, useId, useMemo, useState } from "react";
import type { NodeTypes } from "@xyflow/react";
import { refKey, type ElementRef } from "@genara-io/model";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { buildDetail, linePath, traceLinks, type DetailBox, type DetailRow, type Side } from "../../graph/detail";
import { collectFlows, isInFlow, LINK_KINDS, linksOf, type End, type Scope } from "@/features/graph/model";
import { boundsOf } from "@/features/graph/route";
import type { ConnectionGraph } from "@/features/graph/useConnectionGraph";
import ConnectionCanvas, { LitFlow } from "../ConnectionCanvas/ConnectionCanvas";
import LinePanel from "../ConnectionCanvas/LinePanel";
import { PANEL_ASIDE } from "@/features/graph/components/Panel";
import Unconnected from "../ConnectionCanvas/Unconnected";
import { useLitFlow } from "../ConnectionCanvas/useLitFlow";
import { usePlaces } from "../ConnectionCanvas/usePlaces";
import { useTrail } from "../ConnectionCanvas/useTrail";
import { ArrowHeads, LINK_COLORS } from "@/features/graph/components/KindMark";
import DetailCard, { type DetailCardNode } from "./DetailCard";
import styles from "./ServiceDetail.module.scss";

const nodeTypes: NodeTypes = { card: DetailCard };
const SIDES: Side[] = ["in", "own", "out"];

const matches = (row: DetailRow, needle: string) => [row.end, ...row.far].some((end) => end.label.toLowerCase().includes(needle));

type Props = { data: ConnectionGraph; projectId: string; projectRef: ProjectRef; open: Scope };

/** One service or external tool on its own: who calls which of its elements, and what they use. A row leads to the element. */
export default function ServiceDetail({ data: { graph, links, loose }, projectId, projectRef, open }: Props) {
  const t = useT("connection");
  const marker = useId();
  const [flowId, chooseFlow] = useLitFlow();
  const places = usePlaces(projectId, open.id);
  const trail = useTrail(projectId, graph, open);
  const [query, setQuery] = useState("");
  const [lineKey, setLineKey] = useState<string | null>(trail.view.line ?? null);
  const [hot, setHot] = useState<DetailRow | null>(null);
  const [unfolded, setUnfolded] = useState(false);

  const own = useMemo(() => linksOf(graph, links, open), [graph, links, open]);
  const flows = useMemo(() => collectFlows(own), [own]);
  const flow = flows.find((entry) => entry.id === flowId);
  const needle = query.trim().toLowerCase();
  // What is looked for may be among the folded ones.
  const detail = useMemo(() => buildDetail(graph, links, open, unfolded || needle !== ""), [graph, links, open, unfolded, needle]);
  const boxes = useMemo(() => new Map(detail.boxes.map((box): [string, DetailBox] => [box.key, { ...box, ...places.moved[box.key] }])), [detail, places.moved]);
  const rows = useMemo(() => detail.boxes.flatMap((box) => box.rows), [detail]);

  const line = detail.lines.find((entry) => entry.key === lineKey);
  const lineFlow = flow && line?.links.some((link) => isInFlow(link, flow.id)) ? flow : undefined;
  const lit = useMemo(() => {
    if (line && !lineFlow) return new Set(line.links);
    if (needle && !line) return new Set(rows.filter((row) => matches(row, needle)).flatMap((row) => row.links));
    if (hot && !line) return hot.side === "own" ? traceLinks(graph, links, open, hot.key) : new Set(hot.links);
    return flow ? new Set(own.filter((link) => isInFlow(link, flow.id))) : undefined;
  }, [graph, links, own, open, needle, hot, rows, flow, line, lineFlow]);

  // The row to bring into view: the first one found, or the first of the flow.
  const ownBox = detail.boxes.find((box) => box.side === "own")!;
  const wanted = needle ? ownBox.rows.find((row) => matches(row, needle)) : flow && ownBox.rows.find((row) => row.links.some((link) => isInFlow(link, flow.id)));

  const chooseLine = (key: string | null) => {
    setLineKey(key);
    trail.leave({ line: key });
  };
  const openLine = (key: string | null) => {
    chooseLine(key === lineKey ? null : key);
    setHot(null);
  };
  const toggleUnused = useCallback(() => setUnfolded((before) => !before), []);
  const isDimmed = useCallback((row: DetailRow) => lit !== undefined && row.key !== hot?.key && !(needle && !line && matches(row, needle)) && !row.links.some((link) => lit.has(link)), [lit, hot, needle, line]);
  const nodes = useMemo(
    () =>
      detail.boxes.map((box): DetailCardNode => {
        const { x, y, w, h } = boxes.get(box.key)!;
        const data = { box, projectRef, flowId: flow?.id, loose, edit: targetOfNode(graph, "nodeId" in box.head && box.head.nodeId ? box.head.nodeId : open.id), isDimmed, onHover: setHot, onFold: toggleUnused };
        return { id: box.key, type: "card", position: { x, y }, zIndex: box.key in places.moved ? 1 : 0, width: w, height: h, measured: { width: w, height: h }, data };
      }),
    [detail, boxes, places.moved, projectRef, graph, loose, open.id, flow, isDimmed, toggleUnused],
  );

  const tool: ElementRef | undefined = open.kind === "tool" ? { type: "externalTool", id: open.id } : undefined;
  const kinds = LINK_KINDS.filter((kind) => detail.lines.some((entry) => entry.kind === kind));
  const homeName = (end: End) => graph.services.find((service) => service.id === end.serviceId)?.name ?? end.label;
  // A column has a title as long as it is one.
  const columns = Object.keys(places.moved).length > 0 ? [] : SIDES.flatMap((side) => detail.boxes.find((box) => box.side === side) ?? []);

  const drawLines = (inside: boolean) => {
    const drawn = detail.lines.filter((entry) => (entry.reach !== undefined) === inside).map((entry) => ({ ...entry, path: linePath(entry, boxes) }));
    return (
      <>
        {drawn.map(({ key, kind, path, links: calls }) => {
          const on = !lit || calls.some((link) => lit.has(link));
          return (
            <path
              key={key}
              d={path}
              className={on ? (lit ? styles.lineLit : undefined) : styles.lineDimmed}
              stroke={LINK_COLORS[kind]}
              strokeDasharray={kind === "event" ? "6 5" : undefined}
              markerEnd={`url(#${marker}-${kind})`}
            />
          );
        })}
        {drawn.map(({ key, path }) => (
          <path key={key} d={path} className={`${styles.hit} ${inside ? styles.hitInside : ""}`} data-line={key} onClick={() => openLine(key)} />
        ))}
      </>
    );
  };

  return (
    <ConnectionCanvas<DetailCardNode>
      label={t("detail.label", { name: open.name })}
      projectRef={projectRef}
      open={open}
      actions={<EditButton target={targetOfNode(graph, open.id)} name={open.name} labelled />}
      trail={trail}
      flowId={flow?.id}
      size={detail}
      bounds={boundsOf(boxes.values())}
      aside={line ? PANEL_ASIDE : 0}
      list={{ at: ownBox.y + (wanted?.y ?? 0) }}
      nodes={nodes}
      nodeTypes={nodeTypes}
      places={places}
      onPaneClick={() => openLine(null)}
      search={{
        value: query,
        onChange: (value) => {
          setQuery(value);
          chooseLine(null);
        },
        placeholder: t("detail.search"),
      }}
      tools={flow && <LitFlow name={flow.name} onClear={() => chooseFlow()} />}
      legend={kinds.map((kind) => (
        <LegendKind key={kind} kind={kind} />
      ))}
      over={
        <>
          {own.length === 0 && (
            <Unconnected projectId={projectId} projectRef={projectRef} title={t("element.empty")} accessHref={ROUTES.projectAccess(projectRef, tool ? { by: "receiver", of: refKey(tool) } : { of: serviceKey(open.id) })} shows={tool} />
          )}
          {line && (
            <LinePanel
              projectRef={projectRef}
              title={t("map.pair", { a: homeName(line.links[0]!.from), b: homeName(line.links[0]!.to) })}
              directions={[{ label: t("pair.behind"), links: line.links }]}
              flowId={flow?.id}
              onFlow={chooseFlow}
              onClose={() => openLine(null)}
            />
          )}
        </>
      }>
      {columns.map(({ side, x, y }) => (
        <h3 key={side} className={styles.column} style={{ left: x, top: y - 26 }}>
          {t(side !== "own" ? `detail.${side}` : open.kind === "tool" ? "map.tool" : "detail.service")}
        </h3>
      ))}
      <svg className={styles.lines} aria-hidden>
        <ArrowHeads id={marker} colors={LINK_COLORS} />
        {drawLines(false)}
      </svg>
      <svg className={`${styles.lines} ${styles.linesInside}`} aria-hidden>
        {drawLines(true)}
      </svg>
    </ConnectionCanvas>
  );
}
