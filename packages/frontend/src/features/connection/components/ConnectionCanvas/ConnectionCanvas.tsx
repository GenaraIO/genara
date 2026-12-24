"use client";

import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { getViewportForBounds, ReactFlow, useViewport, ViewportPortal, type Node, type NodeTypes, type ReactFlowInstance } from "@xyflow/react";
import { ChevronRight, Route, X } from "lucide-react";
import { useT } from "@/i18n";
import styles from "./ConnectionCanvas.module.scss";

const PADDING = { x: "32px", y: "60px" } as const;
/** Free above a list for the tools. */
const LIST_TOP = 60;
const ZOOM = { min: 0.15, max: 1.6 };

export type Bounds = { x: number; y: number; width: number; height: number };
export type Crumb = { id: string; name: string; href: string };

type Props<N extends Node> = {
  label: string;
  /** The way from the whole graph to here; the last one is where you are. */
  trail?: { above: Crumb[]; name: string };
  size: { width: number; height: number };
  /** What to show instead of everything. */
  focus?: Bounds;
  /** The width a panel takes on the right. */
  aside?: number;
  /** A long list stands in a readable size from its top; `at` is the height of the row to bring into view. */
  list?: { at?: number };
  nodes?: N[];
  nodeTypes?: NodeTypes;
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
export default function ConnectionCanvas<N extends Node>({ label, trail, size: { width, height }, focus, aside = 0, list, nodes, nodeTypes, onPaneClick, search, tools, legend, children, over }: Props<N>) {
  const t = useT("connection");
  const canvas = useRef<HTMLDivElement>(null);
  const placed = useRef(false);
  const [flow, setFlow] = useState<ReactFlowInstance<N> | null>(null);

  const show = useCallback(
    (bounds: Bounds, animated: boolean) => {
      const box = canvas.current;
      if (!flow || !box) return;
      const viewport = getViewportForBounds(bounds, Math.max(200, box.clientWidth - aside), box.clientHeight, ZOOM.min, 1, PADDING);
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

  const isList = list !== undefined;
  const at = list?.at;
  const listed = useRef<{ at?: number; by: typeof showList } | null>(null);
  useEffect(() => {
    if (!flow || !isList) return;
    // A list moves only to a new row; when a panel takes some of its width, what stands in the middle stays there.
    const before = listed.current;
    if (!before || (at !== undefined && at !== before.at)) showList(at ?? 0, before !== null);
    else if (before.by !== showList) keepList();
    listed.current = { at, by: showList };
  }, [flow, isList, at, showList, keepList]);

  useEffect(() => {
    if (!flow || isList) return;
    show(focus ?? { x: 0, y: 0, width, height }, placed.current);
    placed.current = true;
  }, [flow, isList, show, focus, width, height]);

  return (
    <div className={styles.frame}>
      {trail && (
        <nav className={styles.trail} aria-label={t("detail.trail")}>
          {trail.above.map((crumb) => (
            <Fragment key={crumb.id}>
              <Link href={crumb.href}>{crumb.name}</Link>
              <ChevronRight size={13} aria-hidden />
            </Fragment>
          ))}
          <h2>{trail.name}</h2>
        </nav>
      )}
      <div className={styles.canvas} ref={canvas} role="region" aria-label={label}>
        <ReactFlow<N>
          nodes={nodes ?? []}
          edges={[]}
          nodeTypes={nodeTypes}
          onInit={setFlow}
          onPaneClick={onPaneClick}
          nodesDraggable={false}
          nodesConnectable={false}
          nodesFocusable={false}
          elementsSelectable={false}
          deleteKeyCode={null}
          panOnScroll
          minZoom={ZOOM.min}
          maxZoom={ZOOM.max}>
          <ViewportPortal>{children}</ViewportPortal>
          <Zoom flow={flow} onFit={() => show({ x: 0, y: 0, width, height }, true)} />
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

/** A button of the tools that is on or off. */
export function ToolButton({ on, onClick, children }: { on: boolean; onClick: () => void; children: ReactNode }) {
  return (
    <button type="button" className={on ? styles.toolActive : undefined} aria-pressed={on} onClick={onClick}>
      {children}
    </button>
  );
}

function Zoom<N extends Node>({ flow, onFit }: { flow: ReactFlowInstance<N> | null; onFit: () => void }) {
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
