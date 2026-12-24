"use client";

import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { getViewportForBounds, ReactFlow, useViewport, ViewportPortal, type Node, type NodeTypes, type ReactFlowInstance } from "@xyflow/react";
import { useT } from "@/i18n";
import { useAppRouter } from "@/utils/router";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { layoutGraph } from "../../graph/layout";
import { buildMap, type Layer, type MapNode, type MapPair } from "../../graph/map";
import { useConnectionGraph, type ConnectionGraph } from "../../useConnectionGraph";
import GraphState from "../ConnectionsFrame/GraphState";
import { ArrowHeads, kindClass, KindMark } from "../KindMark";
import MapCard, { CARD_WIDTH, cardHeight, SATELLITE_SIZE, type MapCardNode } from "./MapCard";
import PairPanel, { PANEL_WIDTH } from "./PairPanel";
import styles from "./WorkloadGraph.module.scss";

const nodeTypes: NodeTypes = { card: MapCard };
const PADDING = 56;
const ZOOM = { min: 0.15, max: 1.6 };
const LAYERS: { id: Layer; mark: "actor" | "database" | "externalTool" }[] = [
  { id: "outside", mark: "actor" },
  { id: "databases", mark: "database" },
  { id: "tools", mark: "externalTool" },
];
const LINE_COLORS = { line: "var(--text-muted)", faint: "var(--border-hover)", lit: "var(--accent-primary)" };

type Sign = { kind: "http" | "rpc" | "event"; text: string }[];

const signOf = ({ counts }: MapPair, t: ReturnType<typeof useT<"connection">>): Sign =>
  (["http", "rpc", "event"] as const).filter((kind) => counts[kind] > 0).map((kind) => ({ kind, text: t(`count.${kind}`, { count: counts[kind] }) }));

/** About how wide a sign gets: its letters, a dot before each part and the space around them. */
const signWidth = (sign: Sign): number => sign.reduce((sum, { text }) => sum + text.length * 6.6 + 20, 13);

type Props = { projectId: string; projectRef: ProjectRef };

/** Which workloads talk to which: one line per pair; a line opens what is behind it, a card the workload. */
export default function WorkloadGraph({ projectId, projectRef }: Props) {
  const { data, isError } = useConnectionGraph(projectId);
  return data ? <GraphCanvas data={data} projectRef={projectRef} /> : <GraphState isError={isError} />;
}

function GraphCanvas({ data, projectRef }: { data: ConnectionGraph; projectRef: ProjectRef }) {
  const t = useT("connection");
  const router = useAppRouter();
  const marker = useId();
  const canvas = useRef<HTMLDivElement>(null);
  const [flow, setFlow] = useState<ReactFlowInstance<MapCardNode> | null>(null);
  const [layers, setLayers] = useState<ReadonlySet<Layer>>(new Set());
  const [query, setQuery] = useState("");
  const [hot, setHot] = useState<string | null>(null);
  const [openPair, setOpenPair] = useState<string | null>(null);

  const map = useMemo(() => buildMap(data.graph, data.edges, data.links, layers), [data, layers]);
  const signs = useMemo(() => new Map(map.pairs.filter((entry) => entry.main).map((entry) => [entry.id, signOf(entry, t)])), [map, t]);
  const layout = useMemo(
    () =>
      layoutGraph(
        map.nodes.map((node) => ({ id: node.id, ...(node.kind === "workload" ? { w: CARD_WIDTH, h: cardHeight(node.services.length) } : SATELLITE_SIZE) })),
        map.pairs.map(({ id, a, b }) => ({ id, a, b, label: signWidth(signs.get(id) ?? []) })),
      ),
    [map, signs],
  );
  const pair = map.pairs.find((entry) => entry.id === openPair && entry.main);
  const nameOf = useMemo(() => new Map(data.graph.workloads.map((workload) => [workload.id, workload.name])), [data]);

  const show = useCallback(
    (bounds: { x: number; y: number; width: number; height: number }, aside: number, animated: boolean) => {
      const box = canvas.current;
      if (!flow || !box) return;
      const viewport = getViewportForBounds(bounds, Math.max(200, box.clientWidth - aside), box.clientHeight, ZOOM.min, 1, `${PADDING}px`);
      void flow.setViewport(viewport, animated ? { duration: 220 } : undefined);
    },
    [flow],
  );
  const fit = useCallback((animated = true) => show({ x: 0, y: 0, width: layout.width, height: layout.height }, 0, animated), [show, layout]);
  useEffect(() => fit(false), [fit]);

  // The panel takes the right side: the two workloads move out from under it.
  const togglePair = (next: MapPair | null) => {
    setOpenPair(next?.id ?? null);
    setHot(null);
    if (!next) return fit();
    const ends = [next.a, next.b].map((id) => ({ at: layout.positions.get(id)!, h: cardHeight(data.graph.workloads.find((workload) => workload.id === id)!.services.length) }));
    const x = Math.min(...ends.map((end) => end.at.x));
    const y = Math.min(...ends.map((end) => end.at.y));
    show({ x, y, width: Math.max(...ends.map((end) => end.at.x)) + CARD_WIDTH - x, height: Math.max(...ends.map((end) => end.at.y + end.h)) - y }, PANEL_WIDTH + 24, true);
  };

  const needle = query.trim().toLowerCase();
  const { litNodes, litPairs } = useMemo(() => {
    const everything = { litNodes: undefined, litPairs: undefined };
    const matches = (node: MapNode) => node.kind === "workload" && [node.name, ...node.services].some((name) => name.toLowerCase().includes(needle));
    const found = needle ? new Set(map.nodes.filter(matches).map((node) => node.id)) : undefined;
    const chosen = pair ? new Set([pair.id]) : found ? new Set(map.pairs.filter((entry) => found.has(entry.a) || found.has(entry.b)).map((entry) => entry.id)) : hot ? new Set(map.pairs.filter((entry) => entry.id === hot || entry.a === hot || entry.b === hot).map((entry) => entry.id)) : undefined;
    if (!chosen) return everything;
    const around = map.pairs.filter((entry) => chosen.has(entry.id)).flatMap((entry) => [entry.a, entry.b]);
    return { litPairs: chosen, litNodes: found ?? new Set([...around, ...(hot && !pair ? [hot] : [])]) };
  }, [map, needle, hot, pair]);

  const nodes: MapCardNode[] = useMemo(
    () =>
      map.nodes.map((node): Node<MapCardNode["data"], "card"> => ({
        id: node.id,
        type: "card",
        position: layout.positions.get(node.id)!,
        width: node.kind === "workload" ? CARD_WIDTH : SATELLITE_SIZE.w,
        height: node.kind === "workload" ? cardHeight(node.services.length) : SATELLITE_SIZE.h,
        data: {
          node,
          dimmed: litNodes !== undefined && !litNodes.has(node.id),
          active: node.id === hot || (pair !== undefined && (node.id === pair.a || node.id === pair.b)),
          href: node.kind === "workload" ? ROUTES.projectWorkloadConnections(projectRef, node.id) : ROUTES.projectAccess(projectRef, { by: node.end.type === "database" ? "receiver" : "caller", of: node.end.key }),
          onHover: setHot,
        },
      })),
    [map, layout, litNodes, hot, pair, projectRef],
  );

  const isLit = (entry: MapPair) => !litPairs || litPairs.has(entry.id);

  if (data.graph.workloads.length === 0) return <div className={`${styles.canvas} ${styles.nothing}`}>{t("map.noWorkloads")}</div>;

  return (
    <div className={styles.canvas} ref={canvas} role="region" aria-label={t("map.label")}>
      <ReactFlow<MapCardNode>
        nodes={nodes}
        edges={[]}
        nodeTypes={nodeTypes}
        onInit={setFlow}
        onPaneClick={() => pair && togglePair(null)}
        nodesDraggable={false}
        nodesConnectable={false}
        nodesFocusable={false}
        elementsSelectable={false}
        deleteKeyCode={null}
        minZoom={ZOOM.min}
        maxZoom={ZOOM.max}>
        <ViewportPortal>
          <svg className={styles.lines} aria-hidden>
            <ArrowHeads id={marker} colors={LINE_COLORS} />
            {map.pairs.map((entry) => {
              const color = entry.id === openPair || entry.id === hot ? "lit" : entry.main ? "line" : "faint";
              // The layout may draw a line against its first direction: a cycle, or a callee left of its caller.
              const flipped = layout.positions.get(entry.a)!.x > layout.positions.get(entry.b)!.x;
              const atEnd = flipped ? entry.back : entry.forward;
              const atStart = flipped ? entry.forward : entry.back;
              return (
                <path
                  key={entry.id}
                  d={layout.routes.get(entry.id)!.path}
                  className={isLit(entry) ? styles.line : `${styles.line} ${styles.lineDimmed}`}
                  stroke={LINE_COLORS[color]}
                  strokeWidth={entry.main ? 1.4 + Math.min(3, entry.links.length * 0.4) : 1.3}
                  strokeDasharray={entry.eventsOnly ? "6 5" : undefined}
                  markerEnd={atEnd ? `url(#${marker}-${color})` : undefined}
                  markerStart={atStart ? `url(#${marker}-${color})` : undefined}
                />
              );
            })}
          </svg>
          {map.pairs
            .filter((entry) => entry.main)
            .map((entry) => {
              const { label } = layout.routes.get(entry.id)!;
              const shown = signs.get(entry.id)!;
              return (
                <button
                  key={entry.id}
                  type="button"
                  className={["nopan", styles.pill, entry.id === openPair ? styles.pillActive : "", isLit(entry) ? "" : styles.dimmed].join(" ")}
                  style={{ transform: `translate(-50%, -50%) translate(${label.x}px, ${label.y}px)` }}
                  aria-expanded={entry.id === openPair}
                  aria-label={`${t("map.pair", { a: nameOf.get(entry.a)!, b: nameOf.get(entry.b)! })}: ${shown.map((part) => part.text).join(", ")}`}
                  onClick={() => togglePair(entry.id === openPair ? null : entry)}
                  onMouseEnter={() => setHot(entry.id)}
                  onMouseLeave={() => setHot(null)}>
                  {shown.map((part) => (
                    <span key={part.kind} className={`${styles.part} ${kindClass(part.kind)}`}>
                      {part.text}
                    </span>
                  ))}
                </button>
              );
            })}
        </ViewportPortal>
        <Zoom flow={flow} onFit={() => fit()} />
      </ReactFlow>

      <div className={styles.tools}>
        <input
          type="search"
          className={styles.search}
          value={query}
          onChange={(event) => {
            setQuery(event.target.value);
            setOpenPair(null);
          }}
          placeholder={t("map.search")}
          aria-label={t("map.search")}
        />
        <div className={styles.layers} role="group" aria-label={t("map.layers")}>
          {LAYERS.map(({ id, mark }) => {
            const on = layers.has(id);
            return (
              <button
                key={id}
                type="button"
                className={on ? styles.layerActive : undefined}
                aria-pressed={on}
                onClick={() => {
                  setLayers(new Set(on ? [...layers].filter((layer) => layer !== id) : [...layers, id]));
                  setOpenPair(null);
                }}>
                <KindMark type={mark} size={13} />
                {t(`map.layer.${id}`)}
              </button>
            );
          })}
        </div>
      </div>
      <p className={styles.legend}>
        <span>{t("map.legendCalls")}</span>
        <span className={styles.legendEvents}>{t("map.legendEvents")}</span>
      </p>
      {data.edges.length === 0 && (
        <div className={styles.empty}>
          <span>
            <strong>{t("map.emptyTitle")}</strong>
            {t("map.emptyText")}
          </span>
          <Link href={ROUTES.projectAccess(projectRef)} className="cta-button medium-button">
            {t("map.emptyAction")}
          </Link>
        </div>
      )}
      {pair && (
        <PairPanel
          graph={data.graph}
          pair={pair}
          names={[nameOf.get(pair.a)!, nameOf.get(pair.b)!]}
          onOpen={(workloadId, element) => router.push(ROUTES.projectWorkloadConnections(projectRef, workloadId, element))}
          onClose={() => togglePair(null)}
        />
      )}
    </div>
  );
}

function Zoom({ flow, onFit }: { flow: ReactFlowInstance<MapCardNode> | null; onFit: () => void }) {
  const t = useT("connection");
  const { zoom } = useViewport();
  return (
    <div className={`${styles.zoom} nopan`}>
      <button type="button" aria-label={t("map.zoomOut")} onClick={() => void flow?.zoomOut({ duration: 120 })}>
        −
      </button>
      <span>{Math.round(zoom * 100)}%</span>
      <button type="button" aria-label={t("map.zoomIn")} onClick={() => void flow?.zoomIn({ duration: 120 })}>
        +
      </button>
      <button type="button" onClick={onFit}>
        {t("map.fit")}
      </button>
    </div>
  );
}
