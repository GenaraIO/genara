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
import type { WorkflowPalette, WorkflowPosition } from "@core/schemas/workflow";
import type { AccessLevel, WorkflowGraph } from "../../doc";
import {
  WORKFLOW_NODE_TYPE,
  mergeEdges,
  mergeNodes,
  pointsIntoForeignProcess,
  toFlow,
  type WorkflowEdge,
  type WorkflowNode as WorkflowNodeType,
} from "../../flow";
import CanvasMenu, { type CanvasMenuTarget } from "./CanvasMenu";
import CanvasToolbar, { type CanvasHistory, type CanvasTool } from "./CanvasToolbar";
import WorkflowNode from "./WorkflowNode";
import { NodeOpenContext } from "./nodeOpen";
import AccessInspector from "./AccessInspector";
import styles from "./WorkflowCanvas.module.scss";

const nodeTypes: NodeTypes = { [WORKFLOW_NODE_TYPE]: WorkflowNode };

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
  event: edgeLook("var(--color-amber-border)", 1.5, "5 4"),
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

interface WorkflowCanvasProps {
  graph: WorkflowGraph;
  palette: WorkflowPalette;
  onMove: (id: string, position: WorkflowPosition) => void;
  onConnect: (originId: string, destinationId: string) => void;
  onSetAccess: (connectorId: string, access: AccessLevel) => void;
  onRemove: (ids: { elements: string[]; connectors: string[] }) => void;
  onOpenNode?: (node: WorkflowNodeType["data"]) => void;
  history: CanvasHistory;
}

export default function WorkflowCanvas({
  graph,
  palette,
  onMove,
  onConnect,
  onSetAccess,
  onRemove,
  onOpenNode,
  history,
}: WorkflowCanvasProps) {
  const t = useT("workflow");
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
          direction: hasMessage("workflow", `flow.dir.${direction}`)
            ? t(`flow.dir.${direction}` as MessageKey<"workflow">)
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
  const flow = useMemo(() => toFlow(graph, palette), [graph, palette]);
  const [nodes, setNodes] = useState<WorkflowNodeType[]>(flow.nodes);
  const [edges, setEdges] = useState<WorkflowEdge[]>(flow.edges);
  const dragging = useRef(new Set<string>());
  const pending = useRef(new Map<string, WorkflowPosition>());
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
    (changes: NodeChange<WorkflowNodeType>[]) => {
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
      if (removed.length > 0) onRemove({ elements: removed, connectors: [] });
    },
    [commit, onRemove],
  );

  const onEdgesChange = useCallback(
    (changes: EdgeChange<WorkflowEdge>[]) => {
      const removed = changes
        .filter((change) => change.type === "remove")
        .map((change) => change.id);
      setEdges((current) =>
        applyEdgeChanges(
          changes.filter((change) => change.type !== "remove"),
          current,
        ),
      );
      if (removed.length > 0) onRemove({ elements: [], connectors: removed });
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
      elements: current.filter((node) => node.selected).map((node) => node.id),
      connectors: currentEdges.filter((edge) => edge.selected).map((edge) => edge.id),
    };
    setMenuTarget({ ...ids, x: event.clientX, y: event.clientY });
  }, []);

  // A right-click on part of the selection acts on all of it, as on any whiteboard.
  const onNodeContextMenu = useCallback(
    (event: MouseEvent, node: WorkflowNodeType) =>
      openMenu(event, node.selected ? undefined : { elements: [node.id], connectors: [] }),
    [openMenu],
  );

  const onEdgeContextMenu = useCallback(
    (event: MouseEvent, edge: WorkflowEdge) =>
      openMenu(event, edge.selected ? undefined : { elements: [], connectors: [edge.id] }),
    [openMenu],
  );

  const onSelectionContextMenu = useCallback((event: MouseEvent) => openMenu(event), [openMenu]);

  const deleteTarget = useCallback(
    ({ elements, connectors }: CanvasMenuTarget) => onRemove({ elements, connectors }),
    [onRemove],
  );

  const isValidConnection = useCallback(
    (connection: Connection | WorkflowEdge) =>
      !pointsIntoForeignProcess(graph, palette, connection.source, connection.target),
    [graph, palette],
  );

  const handleConnect = useCallback(
    (connection: Connection) => onConnect(connection.source, connection.target),
    [onConnect],
  );

  // A string, not the node list: it stays equal for the whole drag, so the edges are not rebuilt per frame.
  const selectedKey = nodes
    .filter((node) => node.selected)
    .map((node) => node.id)
    .join(" ");

  // One selected arrow into a database opens its inspector; anything else leaves it closed.
  const selectedEdges = edges.filter((edge) => edge.selected);
  const inspected =
    selectedEdges.length === 1 && selectedEdges[0]!.data?.kind === "access"
      ? selectedEdges[0]
      : undefined;
  const labelOf = (id: string) => nodes.find((node) => node.id === id)?.data.label || t("element");

  const styledEdges = useMemo(() => {
    const selected = new Set(selectedKey.split(" "));
    return edges.map((edge) => {
      const kind = edge.data?.kind ?? "call";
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
          {inspected ? (
            <Panel position="top-right">
              <AccessInspector
                origin={labelOf(inspected.source)}
                target={labelOf(inspected.target)}
                access={inspected.data!.access!}
                onChange={(access) => onSetAccess(inspected.id, access)}
              />
            </Panel>
          ) : null}
          <Background variant={BackgroundVariant.Dots} gap={24} size={1} />
          <Controls position="bottom-right" showInteractive={false} />
        </ReactFlow>
      </NodeOpenContext.Provider>
      <CanvasMenu target={menuTarget} onDelete={deleteTarget} />
    </div>
  );
}
