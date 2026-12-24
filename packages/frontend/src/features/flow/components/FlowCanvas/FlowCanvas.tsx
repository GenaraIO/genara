"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import {
  applyEdgeChanges,
  applyNodeChanges,
  Background,
  BackgroundVariant,
  Controls,
  MarkerType,
  Panel,
  ReactFlow,
  SelectionMode,
  type Connection,
  type EdgeChange,
  type EdgeMarker,
  type NodeChange,
  type NodeTypes,
  type ReactFlowProps,
} from "@xyflow/react";
import { hasMessage, useT, type MessageKey } from "@/i18n";
import { refKey } from "@genara-io/model";
import type { FlowPalette, FlowPosition } from "@core/schemas/flow";
import type { FlowGraph } from "../../doc";
import {
  FLOW_NODE_TYPE,
  mergeEdges,
  mergeNodes,
  orientNodes,
  toFlow,
  type AccessLevel,
  type FlowEdge,
  type FlowNode as FlowNodeType,
} from "../../canvas";
import CanvasMenu, { type CanvasMenuTarget } from "./CanvasMenu";
import CanvasToolbar, { type CanvasHistory, type CanvasTool } from "./CanvasToolbar";
import FlowNode from "./FlowNode";
import { NodeOpenContext } from "./nodeOpen";
import EdgeInspector from "./EdgeInspector";
import styles from "./FlowCanvas.module.scss";

const nodeTypes: NodeTypes = { [FLOW_NODE_TYPE]: FlowNode };

const DELETE_KEYS = ["Backspace", "Delete"];

const FIT_VIEW = { maxZoom: 1 };

// Peers see a drag live, but the document takes at most one write per interval instead of one per frame.
const DRAG_COMMIT_MS = 50;

const edgeLook = (color: string, strokeWidth = 1.5, strokeDasharray?: string) => ({
  style: { stroke: color, strokeWidth, strokeDasharray },
  labelStyle: { fill: "var(--text-secondary)", fontSize: 10, fontFamily: "var(--font-geist-mono), monospace" },
  labelBgStyle: { fill: "var(--bg-inset)", stroke: "var(--border-default)", strokeWidth: 1 },
  labelBgPadding: [6, 3] as [number, number],
  labelBgBorderRadius: 4,
  markerEnd: { type: MarkerType.ArrowClosed, color, width: 16, height: 16 } satisfies EdgeMarker,
});

const EDGE_LOOKS = {
  call: edgeLook("var(--border-hover)"),
  trigger: edgeLook("var(--color-amber-border)", 1.5, "5 4"),
  // Its connection does not exist yet: saving creates it.
  fresh: edgeLook("var(--color-success)", 1.5, "2 3"),
  access: edgeLook("var(--badge-ref-text)", 1.75),
  highlighted: edgeLook("var(--accent-primary)", 2),
};

const MULTI_SELECT_KEYS = ["Shift", "Meta", "Control"];

// Select: a drag on empty canvas draws a selection box, the middle button still pans. Hand: every drag pans.
const TOOL_PROPS: Record<
  CanvasTool,
  Pick<ReactFlowProps, "panOnDrag" | "selectionOnDrag" | "nodesDraggable" | "elementsSelectable">
> = {
  select: { panOnDrag: [1], selectionOnDrag: true, nodesDraggable: true, elementsSelectable: true },
  hand: {
    panOnDrag: true,
    selectionOnDrag: false,
    nodesDraggable: false,
    elementsSelectable: false,
  },
};

interface FlowCanvasProps {
  graph: FlowGraph;
  palette: FlowPalette;
  /** The connections of the project by id, with their access: an edge whose connection is missing shows as new. */
  known: ReadonlyMap<string, AccessLevel | undefined>;
  onMove: (key: string, position: FlowPosition) => void;
  onConnect: (fromNode: string, toNode: string) => void;
  onRemove: (keys: { nodes: string[]; edges: string[] }) => void;
  onMerge: (keys: string[]) => void;
  onSplit: (key: string) => void;
  onOpenNode?: (node: FlowNodeType["data"]) => void;
  history: CanvasHistory;
}

export default function FlowCanvas({
  graph,
  palette,
  known,
  onMove,
  onConnect,
  onRemove,
  onMerge,
  onSplit,
  onOpenNode,
  history,
}: FlowCanvasProps) {
  const t = useT("flow");
  // React Flow's own screen-reader and control labels, in the language of the page.
  const ariaLabelConfig = useMemo(
    () => ({
      "node.a11yDescription.default": t("flow.node"),
      "node.a11yDescription.keyboardDisabled": t("flow.nodeKeyboard"),
      "node.a11yDescription.ariaLiveMessage": ({
        direction,
        x,
        y,
      }: {
        direction: string;
        x: number;
        y: number;
      }) =>
        t("flow.moved", {
          direction: hasMessage("flow", `flow.dir.${direction}`)
            ? t(`flow.dir.${direction}` as MessageKey<"flow">)
            : direction,
          x,
          y,
        }),
      "edge.a11yDescription.default": t("flow.edge"),
      "controls.ariaLabel": t("flow.controls"),
      "controls.zoomIn.ariaLabel": t("flow.zoomIn"),
      "controls.zoomOut.ariaLabel": t("flow.zoomOut"),
      "controls.fitView.ariaLabel": t("flow.fitView"),
      "controls.interactive.ariaLabel": t("flow.interactive"),
      "minimap.ariaLabel": t("flow.minimap"),
      "handle.ariaLabel": t("flow.handle"),
    }),
    [t],
  );
  const flow = useMemo(() => toFlow(graph, palette, known), [graph, palette, known]);
  const [nodes, setNodes] = useState<FlowNodeType[]>(flow.nodes);
  const [edges, setEdges] = useState<FlowEdge[]>(flow.edges);
  const dragging = useRef(new Set<string>());
  const pending = useRef(new Map<string, FlowPosition>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    setNodes((current) => mergeNodes(current, flow.nodes, dragging.current));
    setEdges((current) => mergeEdges(current, flow.edges));
  }, [flow]);

  const commit = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const positions = [...pending.current];
    pending.current.clear();
    for (const [id, position] of positions) onMove(id, position);
  }, [onMove]);

  useEffect(() => commit, [commit]);

  // Not the document directly: it would rebuild every node per pointer move and drop React Flow's measurements.
  const onNodesChange = useCallback(
    (changes: NodeChange<FlowNodeType>[]) => {
      const removed: string[] = [];
      let settled = false;
      for (const change of changes) {
        if (change.type === "remove") removed.push(change.id);
        if (change.type !== "position") continue;
        if (change.position) pending.current.set(change.id, change.position);
        if (change.dragging) {
          dragging.current.add(change.id);
        } else {
          dragging.current.delete(change.id);
          settled = true;
        }
      }

      setNodes((current) =>
        applyNodeChanges(
          changes.filter((change) => change.type !== "remove"),
          current,
        ),
      );
      if (settled) commit();
      else if (pending.current.size > 0 && !timer.current) {
        timer.current = setTimeout(commit, DRAG_COMMIT_MS);
      }
      if (removed.length > 0) onRemove({ nodes: removed, edges: [] });
    },
    [commit, onRemove],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange<FlowEdge>[]) => {
      const removed = changes
        .filter((change) => change.type === "remove")
        .map((change) => change.id);
      setEdges((current) =>
        applyEdgeChanges(
          changes.filter((change) => change.type !== "remove"),
          current,
        ),
      );
      if (removed.length > 0) onRemove({ nodes: [], edges: removed });
    },
    [onRemove],
  );

  const [tool, setTool] = useState<CanvasTool>("select");
  const [menuTarget, setMenuTarget] = useState<CanvasMenuTarget | null>(null);
  const latest = useRef({ nodes, edges });
  useEffect(() => {
    latest.current = { nodes, edges };
  }, [nodes, edges]);

  const openMenu = useCallback((event: MouseEvent, picked?: Omit<CanvasMenuTarget, "x" | "y">) => {
    event.preventDefault();
    const { nodes: current, edges: currentEdges } = latest.current;
    const ids = picked ?? {
      nodes: current.filter((node) => node.selected).map((node) => node.id),
      edges: currentEdges.filter((edge) => edge.selected).map((edge) => edge.id),
    };
    setMenuTarget({ ...ids, x: event.clientX, y: event.clientY });
  }, []);

  // A right-click on part of the selection acts on all of it, as on any whiteboard.
  const onNodeContextMenu = useCallback(
    (event: MouseEvent, node: FlowNodeType) =>
      openMenu(event, node.selected ? undefined : { nodes: [node.id], edges: [] }),
    [openMenu],
  );

  const onEdgeContextMenu = useCallback(
    (event: MouseEvent, edge: FlowEdge) =>
      openMenu(event, edge.selected ? undefined : { nodes: [], edges: [edge.id] }),
    [openMenu],
  );

  const onSelectionContextMenu = useCallback((event: MouseEvent) => openMenu(event), [openMenu]);

  const deleteTarget = useCallback(({ nodes: keys, edges: edgeKeys }: CanvasMenuTarget) => onRemove({ nodes: keys, edges: edgeKeys }), [onRemove]);

  // Boxes of one element may become one; a box with several edges may be split apart.
  const canMerge = useCallback(
    (keys: string[]) => {
      const refs = new Map(graph.nodes.map((node) => [node.key, refKey(node.ref)]));
      return new Set(keys.map((key) => refs.get(key))).size === 1;
    },
    [graph],
  );
  const canSplit = useCallback(
    (key: string) => graph.edges.filter((edge) => edge.fromNode === key || edge.toNode === key).length > 1,
    [graph],
  );

  // A pair that cannot be connected either way is refused; a one-way pair drawn backwards is turned on connect.
  const isValidConnection = useCallback(
    (connection: Connection | FlowEdge) => orientNodes(graph, connection.source, connection.target) !== undefined,
    [graph],
  );

  const handleConnect = useCallback(
    (connection: Connection) => {
      const oriented = orientNodes(graph, connection.source, connection.target);
      if (oriented) onConnect(oriented.fromNode, oriented.toNode);
    },
    [graph, onConnect],
  );

  // A string, not the node list: it stays equal for the whole drag, so the edges are not rebuilt per frame.
  const selectedKey = nodes
    .filter((node) => node.selected)
    .map((node) => node.id)
    .join(" ");

  // One selected edge opens its inspector; anything else leaves it closed.
  const selectedEdges = edges.filter((edge) => edge.selected);
  const inspected = selectedEdges.length === 1 ? selectedEdges[0] : undefined;
  const labelOf = (id: string) => nodes.find((node) => node.id === id)?.data.label || t("element");

  const styledEdges = useMemo(() => {
    const selected = new Set(selectedKey.split(" "));
    return edges.map((edge) => {
      const kind = edge.data?.isNew ? "fresh" : (edge.data?.kind ?? "call");
      const highlighted = edge.selected || selected.has(edge.source) || selected.has(edge.target);
      return { ...edge, ...EDGE_LOOKS[highlighted ? "highlighted" : kind] };
    });
  }, [edges, selectedKey]);

  return (
    <div className={`${styles.canvas} ${tool === "hand" ? styles.canvasHand : ""}`}>
      <NodeOpenContext.Provider value={onOpenNode}>
        <ReactFlow
          {...TOOL_PROPS[tool]}
          selectionMode={SelectionMode.Partial}
          multiSelectionKeyCode={MULTI_SELECT_KEYS}
          nodes={nodes}
          edges={styledEdges}
          nodeTypes={nodeTypes}
          onNodesChange={onNodesChange}
          onEdgesChange={onEdgesChange}
          onConnect={handleConnect}
          isValidConnection={isValidConnection}
          onNodeContextMenu={onNodeContextMenu}
          onEdgeContextMenu={onEdgeContextMenu}
          onSelectionContextMenu={onSelectionContextMenu}
          deleteKeyCode={DELETE_KEYS}
          fitView
          fitViewOptions={FIT_VIEW}
          ariaLabelConfig={ariaLabelConfig}>
          <Panel position="top-left">
            <CanvasToolbar tool={tool} onChange={setTool} history={history} />
          </Panel>
          {inspected?.data ? (
            <Panel position="top-right">
              <EdgeInspector
                origin={labelOf(inspected.source)}
                target={labelOf(inspected.target)}
                connectionId={inspected.data.connectionId}
                isNew={inspected.data.isNew}
                access={inspected.data.access}
              />
            </Panel>
          ) : null}
          <Background variant={BackgroundVariant.Dots} gap={24} size={1} />
          <Controls position="bottom-right" showInteractive={false} />
        </ReactFlow>
      </NodeOpenContext.Provider>
      <CanvasMenu
        target={menuTarget}
        canMerge={canMerge}
        canSplit={canSplit}
        onDelete={deleteTarget}
        onMerge={onMerge}
        onSplit={onSplit}
      />
    </div>
  );
}
