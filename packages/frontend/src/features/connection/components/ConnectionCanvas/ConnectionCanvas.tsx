"use client";

import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { getViewportForBounds, ReactFlow, useViewport, ViewportPortal, type Node, type NodeTypes, type ReactFlowInstance } from "@xyflow/react";
import { ArrowLeft, ChevronRight, Route, X } from "lucide-react";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import type { LinkKind, Scope } from "../../graph/model";
import { kindClass } from "../KindMark";
import styles from "./ConnectionCanvas.module.scss";
import type { Places } from "./usePlaces";
import type { Trail } from "./useTrail";

const PADDING = { x: "32px", y: "60px" } as const;
/** Free above a list for the tools. */
const LIST_TOP = 60;
const ZOOM = { min: 0.15, max: 1.6 };
/** Smaller than this, nobody reads a card; a long column starts at up to the larger one. */
const READABLE = { min: 0.6, max: 0.85 };
/** What moves less was a click. */
const CLICK_DISTANCE = 4;

export type Bounds = { x: number; y: number; width: number; height: number };

type Props<N extends Node> = {
  label: string;
  projectRef: ProjectRef;
  /** What is open, when that is not the whole graph: the way back up stands above the picture. */
  open?: Scope;
  /** Where one came from, and how it looked here before. */
  trail: Trail;
  /** The flow that stays lit on the way. */
  flowId?: string;
  /** What the picture takes by itself: the view follows when it changes. */
  size: { width: number; height: number };
  /** What it takes with the cards where they stand now. */
  bounds: Bounds;
  /** What to show instead of everything; the view follows when the key changes. */
  focus?: Bounds & { key: string };
  /** The height to start at when everything together would be too small to read. */
  anchor?: number;
  /** The width a panel takes on the right. */
  aside?: number;
  /** A long list stands in a readable size from its top; `at` is the height of the row to bring into view. */
  list?: { at?: number };
  nodes: N[];
  nodeTypes: NodeTypes;
  places: Places;
  onPaneClick?: () => void;
  search: { value: string; onChange: (value: string) => void; placeholder: string };
  tools: ReactNode;
  legend: ReactNode;
  /** What stands in the picture, beside the nodes. */
  children: ReactNode;
  /** What stands over the picture. */
  over?: ReactNode;
};

/** The surface every step of the connections graph is drawn on: move, zoom, search, and the way back up. */
export default function ConnectionCanvas<N extends Node>({ label, projectRef, open, trail, flowId, size: { width, height }, bounds, focus, anchor, aside = 0, list, nodes, nodeTypes, places, onPaneClick, search, tools, legend, children, over }: Props<N>) {
  const t = useT("connection");
  const canvas = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  const [flow, setFlow] = useState<ReactFlowInstance<N> | null>(null);

  const show = useCallback(
    (part: Bounds, animated: boolean, middle?: number) => {
      const box = canvas.current;
      if (!flow || !box) return;
      const free = Math.max(200, box.clientWidth - aside);
      const fitting = getViewportForBounds(part, free, box.clientHeight, ZOOM.min, 1, PADDING);
      const zoom = Math.min(READABLE.max, Math.max(READABLE.min, (free - 64) / part.width));
      const viewport = middle !== undefined && fitting.zoom < READABLE.min ? { x: free / 2 - (part.x + part.width / 2) * zoom, y: box.clientHeight / 2 - middle * zoom, zoom } : fitting;
      void flow.setViewport(viewport, animated ? { duration: 220 } : undefined);
    },
    [flow, aside],
  );
  const showList = useCallback(
    (at: number, animated: boolean) => {
      const box = canvas.current;
      if (!flow || !box) return;
      const free = Math.max(200, box.clientWidth - aside);
      const zoom = Math.min(1, free / width);
      const below = at * zoom + LIST_TOP - box.clientHeight * 0.6;
      void flow.setViewport({ x: (free - width * zoom) / 2, y: LIST_TOP - Math.max(0, below), zoom }, animated ? { duration: 220 } : undefined);
    },
    [flow, aside, width],
  );
  const keepList = useCallback(() => {
    const box = canvas.current;
    if (!flow || !box) return;
    const free = Math.max(200, box.clientWidth - aside);
    const zoom = Math.min(1, free / width);
    const middle = box.clientHeight / 2;
    const now = flow.getViewport();
    void flow.setViewport({ x: (free - width * zoom) / 2, y: Math.min(LIST_TOP, middle - ((middle - now.y) / now.zoom) * zoom), zoom }, { duration: 220 });
  }, [flow, aside, width]);

  // On the way back it stands as it was left.
  const { view, leave, back } = trail;
  const seen = useRef(view.viewport);
  useEffect(() => {
    if (!flow) return;
    return () => leave({ viewport: flow.getViewport() });
  }, [flow, leave]);

  const isList = list !== undefined;
  const at = list?.at;
  const listed = useRef<{ at?: number; by: typeof showList } | null>(null);
  useEffect(() => {
    if (!flow || !isList) return;
    // A list moves only to a new row; when a panel takes some of its width, what stands in the middle stays there.
    const before = listed.current;
    if (!before && seen.current) void flow.setViewport(seen.current);
    else if (!before || (at !== undefined && at !== before.at)) showList(at ?? 0, before !== null);
    else if (before.by !== showList) keepList();
    listed.current = { at, by: showList };
  }, [flow, isList, at, showList, keepList]);

  // A card on the move changes the bounds, and the view must not follow it.
  const latest = useRef({ bounds, focus, anchor });
  useEffect(() => {
    latest.current = { bounds, focus, anchor };
  });
  const focusKey = focus?.key;
  const { round } = places;
  useEffect(() => {
    if (!flow || isList) return;
    const now = latest.current;
    if (!placed.current && seen.current) void flow.setViewport(seen.current);
    else show(now.focus ?? now.bounds, placed.current, now.focus ? undefined : now.anchor);
    placed.current = true;
  }, [flow, isList, show, focusKey, width, height, round]);

  return (
    <div className={styles.frame}>
      {open && (
        <nav className={styles.trail} aria-label={t("detail.trail")}>
          {back && (
            <Link href={back.id === "" ? ROUTES.projectConnections(projectRef, flowId) : ROUTES.projectConnectionNode(projectRef, back.id, flowId)} className={styles.back}>
              <ArrowLeft size={16} aria-hidden />
              {back.name === undefined ? t("detail.backToGraph") : t("detail.backTo", { name: back.name })}
            </Link>
          )}
          <Link href={ROUTES.projectConnections(projectRef, flowId)}>{t("detail.back")}</Link>
          <ChevronRight size={13} aria-hidden />
          {open.above.map((step) => (
            <Fragment key={step.id}>
              <Link href={ROUTES.projectConnectionNode(projectRef, step.id, flowId)}>{step.name}</Link>
              <ChevronRight size={13} aria-hidden />
            </Fragment>
          ))}
          <h2>{open.name}</h2>
        </nav>
      )}
      <div className={styles.canvas} ref={canvas} role="region" aria-label={label}>
        <ReactFlow<N>
          nodes={nodes}
          edges={[]}
          nodeTypes={nodeTypes}
          onInit={setFlow}
          onPaneClick={onPaneClick}
          onNodesChange={places.onNodesChange}
          nodeDragThreshold={CLICK_DISTANCE}
          nodeClickDistance={CLICK_DISTANCE}
          nodesConnectable={false}
          nodesFocusable={false}
          elementsSelectable={false}
          deleteKeyCode={null}
          panOnScroll
          minZoom={ZOOM.min}
          maxZoom={ZOOM.max}>
          <ViewportPortal>{children}</ViewportPortal>
          <Zoom flow={flow} onFit={() => show(bounds, true)} onArrange={Object.keys(places.moved).length > 0 ? places.arrange : undefined} />
        </ReactFlow>
        <div className={styles.tools}>
          <input type="search" className={styles.search} value={search.value} onChange={(event) => search.onChange(event.target.value)} placeholder={search.placeholder} aria-label={search.placeholder} />
          <div className={styles.toolGroup}>{tools}</div>
        </div>
        <p className={styles.legend} style={aside > 0 ? { right: aside } : undefined}>{legend}</p>
        {over}
      </div>
    </div>
  );
}

/** The flow that is lit, and the way to put it out. */
export function LitFlow({ name, onClear }: { name: string; onClear: () => void }) {
  const t = useT("connection");
  return (
    <button type="button" className={styles.toolActive} aria-label={t("flows.clear", { name })} title={t("flows.clear", { name })} onClick={onClear}>
      <Route size={13} aria-hidden />
      {name}
      <X size={13} aria-hidden />
    </button>
  );
}

/** A way to call, in the colour its lines have. */
export function LegendKind({ kind }: { kind: LinkKind }) {
  const t = useT("connection");
  return <span className={`${kindClass(kind)} ${kind === "event" ? styles.legendDashed : ""}`}>{t(`link.${kind}`)}</span>;
}

/** A button of the tools that is on or off. */
export function ToolButton({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={on ? styles.toolActive : undefined} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

function Zoom<N extends Node>({ flow, onFit, onArrange }: { flow: ReactFlowInstance<N> | null; onFit: () => void; onArrange?: () => void }) {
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
      {onArrange && (
        <button type="button" title={t("map.arrangeHint")} onClick={onArrange}>
          {t("map.arrange")}
        </button>
      )}
    </div>
  );
}
