"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import {
  applyEdgeChanges,
  applyNodeChanges,
  getViewportForBounds,
  ReactFlow,
  SelectionMode,
  type Connection,
  type EdgeChange,
  type EdgeTypes,
  type NodeChange,
  type NodeTypes,
  type OnConnectEnd,
  type ReactFlowInstance,
  type ReactFlowProps,
} from "@xyflow/react";
import { Plus } from "lucide-react";
import { ElementPicker } from "@/features/element";
import canvasStyles from "@/features/graph/components/canvas.module.scss";
import { CLICK_DISTANCE, PADDING, ZOOM } from "@/features/graph/components/canvas";
import { ConnectContext, dropTarget, type HandleStart } from "@/features/graph/components/ConnectHandle";
import LegendKind from "@/features/graph/components/LegendKind";
import { PANEL_ASIDE } from "@/features/graph/components/Panel";
import Zoom from "@/features/graph/components/Zoom";
import { ArrowHeads } from "@/features/graph/components/KindMark";
import { ELEMENT_SIZE } from "@/features/graph/layout";
import { LINK_KINDS, type End } from "@/features/graph/model";
import { canPartner, type Way } from "@/features/graph/partners";
import { boundsOf, cardRoutes, type Box, type Point } from "@/features/graph/route";
import type { ConnectionGraph } from "@/features/graph/useConnectionGraph";
import { hasMessage, useT, type MessageKey } from "@/i18n";
import type { ProjectRef } from "@/utils/routes";
import { refKey } from "@genara-io/model";
import type { FlowPosition } from "@core/schemas/flow";
import { arrangeFlow } from "../../arrange";
import { mergeEdges, mergeNodes, orientNodes, toFlow, type FlowEdge, type FlowNode as FlowNodeType, type LineLook } from "../../canvas";
import type { FlowGraph } from "../../doc";
import { planAdd, type FlowStep } from "../../seed";
import CanvasMenu, { type CanvasMenuTarget } from "./CanvasMenu";
import CanvasToolbar, { type CanvasHistory, type CanvasTool } from "./CanvasToolbar";
import EdgePanel from "./EdgePanel";
import FlowLine, { LINE_COLORS, LINE_HEADS } from "./FlowLine";
import FlowNode from "./FlowNode";
import styles from "./FlowCanvas.module.scss";

const nodeTypes: NodeTypes = { card: FlowNode };
const edgeTypes: EdgeTypes = { line: FlowLine };

const DELETE_KEYS = ["Backspace", "Delete"];

const FIT_VIEW = { maxZoom: 1, padding: PADDING };

const DRAWN_LINE = { stroke: "var(--accent-primary)", strokeWidth: 1.6 };

// A drag shows at once, but the document takes at most one write per interval instead of one per frame.
const DRAG_COMMIT_MS = 50;

const MULTI_SELECT_KEYS = ["Shift", "Meta", "Control"];

// Select: a drag on empty canvas draws a selection box, the middle button still pans. Hand: every drag pans.
const TOOL_PROPS: Record<CanvasTool, Pick<ReactFlowProps, "panOnDrag" | "selectionOnDrag" | "nodesDraggable" | "elementsSelectable">> = {
  select: { panOnDrag: [1], selectionOnDrag: true, nodesDraggable: true, elementsSelectable: true },
  hand: { panOnDrag: true, selectionOnDrag: false, nodesDraggable: false, elementsSelectable: false },
};

const boxAt = ({ x, y }: Point): Box => ({ x, y, ...ELEMENT_SIZE });
const isAt = (place: Point | undefined, { x, y }: Point) => place !== undefined && Math.round(place.x) === x && Math.round(place.y) === y;

/** The elements that are being picked: where they go, and what they are connected with. */
type Picking = { at: Point; anchor?: { nodes: string[]; way: Way }; drop?: Point };

interface FlowCanvasProps {
  projectId: string;
  graph: FlowGraph;
  /** Absent while the flow is a draft. */
  flowId?: string;
  projectRef: ProjectRef;
  /** The project's elements and connections: what the boxes stand for, and which arrows are new. */
  connections: ConnectionGraph;
  onMove: (key: string, position: FlowPosition) => void;
  onArrange: () => void;
  onInsert: (step: FlowStep, inPlace: boolean) => void;
  onConnect: (edges: FlowStep["edges"]) => void;
  onRemove: (keys: { nodes: string[]; edges: string[] }) => void;
  onMerge: (keys: string[]) => void;
  onSplit: (key: string) => void;
  history: CanvasHistory;
}

/** One flow in the picture of the connections graph, and the place to edit it. */
export default function FlowCanvas({ projectId, graph, flowId, projectRef, connections, onMove, onArrange, onInsert, onConnect, onRemove, onMerge, onSplit, history }: FlowCanvasProps) {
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
  const flow = useMemo(() => toFlow(graph, connections), [graph, connections]);
  const [nodes, setNodes] = useState<FlowNodeType[]>(flow.nodes);
  const [edges, setEdges] = useState<FlowEdge[]>(flow.edges);
  const [tool, setTool] = useState<CanvasTool>("select");
  const [query, setQuery] = useState("");
  const [hot, setHot] = useState<string | null>(null);
  /** Something is held: a line, a card or a selection box. */
  const [held, setHeld] = useState<HandleStart | "other" | null>(null);
  const [picking, setPicking] = useState<Picking | null>(null);
  const canvas = useRef<HTMLDivElement>(null);
  const [view, setView] = useState<ReactFlowInstance<FlowNodeType, FlowEdge> | null>(null);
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

  /** What is done to a chosen card is done to all of them, but not to those across the line. */
  const groupOf = useCallback((id: string, across?: string) => {
    const chosenIds = latest.current.nodes.filter((node) => node.selected).map((node) => node.id);
    return chosenIds.includes(id) && !(across && chosenIds.includes(across)) ? chosenIds : [id];
  }, []);
  const join = useCallback(
    (source: string, target: string) => {
      const drawn = orientNodes(graph, source, target);
      if (!drawn) return;
      const { fromNode, toNode } = drawn;
      // Of several, only the pairs that go the way the line was drawn.
      const pairs = groupOf(fromNode, toNode).flatMap((from) => groupOf(toNode, fromNode).flatMap((to) => orientNodes(graph, from, to) ?? []).filter((pair) => pair.fromNode === from));
      onConnect(pairs);
    },
    [graph, groupOf, onConnect],
  );

  // Let go on a card, a line ends there; let go beside every card, it asks what it leads to.
  const onConnectEnd: OnConnectEnd = (event, { isValid, fromHandle }) => {
    setHeld(null);
    if (isValid || !fromHandle) return;
    const { at, node, onCanvas } = dropTarget(event);
    const own = fromHandle.nodeId;
    const way: Way = fromHandle.type === "source" ? "out" : "in";
    if (node && node !== own) join(way === "out" ? own : node, way === "out" ? node : own);
    else if (onCanvas && view) setPicking({ at, anchor: { nodes: groupOf(own), way }, drop: view.screenToFlowPosition(at) });
  };
  const askBeside = useCallback(({ node, way }: HandleStart, at: Point) => setPicking({ at, anchor: { nodes: groupOf(node), way } }), [groupOf]);
  const askNew = (button: HTMLElement) => {
    const { left, bottom } = button.getBoundingClientRect();
    setPicking({ at: { x: left, y: bottom + 6 } });
  };

  // A pair that cannot be connected either way is refused; a one-way pair drawn backwards is turned on connect.
  const isValidConnection = useCallback(
    (connection: Connection | FlowEdge) => orientNodes(graph, connection.source, connection.target) !== undefined,
    [graph],
  );

  const handleConnect = useCallback((connection: Connection) => join(connection.source, connection.target), [join]);

  // Only what is drawn decides the places, not where the cards stand: a card on the move asks for no new layout.
  const structure = JSON.stringify([graph.nodes.map(({ key, ref }) => [key, ref.type]), graph.edges.map(({ key, fromNode, toNode }) => [key, fromNode, toNode])]);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const layout = useMemo(() => arrangeFlow(graph), [structure]);
  const isArranged = nodes.every((node) => isAt(layout.positions.get(node.id), node.position));

  // A line between two cards in their places keeps clear of the others; one of a moved card goes straight there.
  const routes = useMemo(() => {
    const boxes = new Map(nodes.map((node) => [node.id, boxAt(node.position)]));
    const placed = new Set(nodes.filter((node) => isAt(layout.positions.get(node.id), node.position)).map((node) => node.id));
    const lines = edges.filter((edge) => boxes.has(edge.source) && boxes.has(edge.target));
    const straight = cardRoutes(
      boxes,
      lines.filter((edge) => !layout.routes.has(edge.id) || !placed.has(edge.source) || !placed.has(edge.target)).map((edge) => ({ id: edge.id, a: edge.source, b: edge.target })),
    );
    return new Map(
      lines.map((edge) => {
        const direct = straight.get(edge.id);
        // The layout may draw a line against its direction: a circle, or a callee left of its caller.
        return [edge.id, direct ? { route: direct, flipped: false } : { route: layout.routes.get(edge.id)!, flipped: layout.positions.get(edge.source)!.x > layout.positions.get(edge.target)!.x }];
      }),
    );
  }, [nodes, edges, layout]);

  // One selected edge opens its panel; anything else leaves it closed.
  const selectedEdges = edges.filter((edge) => edge.selected);
  const chosen = selectedEdges.length === 1 && !nodes.some((node) => node.selected) ? selectedEdges[0] : undefined;
  const endOf = (id: string) => nodes.find((node) => node.id === id)?.data.end;
  const [from, to] = chosen ? [endOf(chosen.source), endOf(chosen.target)] : [];

  const needle = query.trim().toLowerCase();
  const chosenId = chosen?.id;
  const selectedCount = nodes.filter((node) => node.selected).length;
  const lit = useMemo(() => {
    const light = (lines: FlowEdge[], cards: string[] = []) => ({ lines: new Set(lines.map((edge) => edge.id)), cards: new Set([...cards, ...lines.flatMap((edge) => [edge.source, edge.target])]) });
    // While a line is drawn, what it may end on stays lit.
    if (held && held !== "other") {
      const own = nodes.find((node) => node.id === held.node);
      const group = own?.selected ? nodes.filter((node) => node.selected) : own ? [own] : [];
      const anchor = { ends: group.map((node) => node.data.end), way: held.way };
      return light([], [...group.map((node) => node.id), ...nodes.filter((node) => canPartner(anchor, node.data.end)).map((node) => node.id)]);
    }
    if (chosenId) return light(edges.filter((edge) => edge.id === chosenId));
    if (needle) {
      const found = nodes.filter(({ data }) => `${data.end.label} ${data.home ?? ""}`.toLowerCase().includes(needle)).map((node) => node.id);
      return { ...light(edges.filter((edge) => found.includes(edge.source) || found.includes(edge.target))), cards: new Set(found) };
    }
    // While several are chosen, all of them stay in sight.
    return hot && !held && selectedCount < 2 ? light(edges.filter((edge) => [edge.id, edge.source, edge.target].includes(hot)), nodes.some((node) => node.id === hot) ? [hot] : []) : undefined;
  }, [nodes, edges, chosenId, needle, hot, held, selectedCount]);

  const shownNodes = useMemo(() => (lit ? nodes.map((node) => (lit.cards.has(node.id) ? node : { ...node, className: styles.dimmed })) : nodes), [nodes, lit]);
  const shownEdges = useMemo(
    () =>
      edges.map((edge): FlowEdge => {
        const look: LineLook | undefined = lit && !lit.lines.has(edge.id) ? "dimmed" : lit && edge.id === hot ? "lit" : undefined;
        return { ...edge, data: { ...edge.data!, ...routes.get(edge.id), look } };
      }),
    [edges, routes, lit, hot],
  );

  const show = useCallback(
    (positions: Iterable<Point>) => {
      const box = canvas.current;
      const all = [...positions].map(boxAt);
      if (!view || !box || all.length === 0) return;
      void view.setViewport(getViewportForBounds(boundsOf(all), box.clientWidth, box.clientHeight, ZOOM.min, 1, PADDING), { duration: 220 });
    },
    [view],
  );
  const arrange = () => {
    onArrange();
    show(layout.positions.values());
  };

  // A card that was just added comes into view when it stands outside.
  const seen = useRef(new Set(graph.nodes.map((node) => node.key)));
  useEffect(() => {
    const added = graph.nodes.filter((node) => !seen.current.has(node.key));
    seen.current = new Set(graph.nodes.map((node) => node.key));
    const box = canvas.current;
    if (!view || !box || added.length === 0) return;
    const { x, y, zoom } = view.getViewport();
    const isOutside = ({ position }: { position: Point }) => {
      const [left, top] = [position.x * zoom + x, position.y * zoom + y];
      return left < 0 || top < 0 || left + ELEMENT_SIZE.w * zoom > box.clientWidth || top + ELEMENT_SIZE.h * zoom > box.clientHeight;
    };
    if (added.some(isOutside)) show(graph.nodes.map((node) => node.position));
  }, [graph, view, show]);

  // The two cards of the chosen line move out from under its panel.
  const [source, target] = [chosen?.source, chosen?.target];
  useEffect(() => {
    const box = canvas.current;
    const ends = latest.current.nodes.filter((node) => node.id === source || node.id === target);
    if (!view || !box || ends.length === 0) return;
    const { x, y, zoom } = view.getViewport();
    const right = Math.max(...ends.map((node) => node.position.x + ELEMENT_SIZE.w)) * zoom + x;
    const over = right - (box.clientWidth - PANEL_ASIDE - 12);
    if (over > 0) void view.setViewport({ x: x - over, y, zoom }, { duration: 220 });
  }, [view, source, target]);

  const present = useMemo(() => new Set(graph.nodes.map((node) => refKey(node.ref))), [graph]);
  const anchor = useMemo(() => {
    if (!picking?.anchor) return undefined;
    const { nodes: keys, way } = picking.anchor;
    const ends = keys.flatMap((key) => flow.nodes.find((node) => node.id === key)?.data.end ?? []);
    return ends.length > 0 ? { ends, way } : undefined;
  }, [picking, flow]);
  const pickedFor = anchor && (anchor.ends.length > 1 ? t("add.several", { count: anchor.ends.length }) : anchor.ends[0]!.label);
  const closePicker = useCallback(() => setPicking(null), []);
  const add = (ends: End[]) => {
    if (!picking) return;
    const step = planAdd(
      graph,
      ends.map((end) => end.ref),
      { anchor: picking.anchor, drop: picking.drop, connections: connections.edges },
    );
    // Where somebody let the line go, the card stays.
    onInsert(step, isArranged && !picking.drop);
  };

  const kinds = LINK_KINDS.filter((kind) => edges.some((edge) => edge.data?.kind === kind));
  const release = () => setHeld(null);
  const hover = (id: string) => setHot(id);
  const leave = () => setHot(null);
  const deselect = () => setEdges((current) => current.map((edge) => (edge.selected ? { ...edge, selected: false } : edge)));

  return (
    <ConnectContext.Provider value={askBeside}>
      <div className={canvasStyles.frame}>
        <div className={[canvasStyles.canvas, styles.multi, tool === "hand" ? styles.hand : "", held && held !== "other" ? styles.connecting : ""].join(" ")} ref={canvas} role="region" aria-label={t("canvas")}>
          <ReactFlow<FlowNodeType, FlowEdge>
            {...TOOL_PROPS[tool]}
            selectionMode={SelectionMode.Partial}
            multiSelectionKeyCode={MULTI_SELECT_KEYS}
            nodes={shownNodes}
            edges={shownEdges}
            nodeTypes={nodeTypes}
            edgeTypes={edgeTypes}
            onInit={setView}
            onNodesChange={onNodesChange}
            onEdgesChange={onEdgesChange}
            onConnect={handleConnect}
            isValidConnection={isValidConnection}
            onConnectStart={(_, { nodeId, handleType }) => nodeId && setHeld({ node: nodeId, way: handleType === "source" ? "out" : "in" })}
            onConnectEnd={onConnectEnd}
            connectOnClick={false}
            connectionDragThreshold={CLICK_DISTANCE}
            onNodeDragStart={() => setHeld("other")}
            onNodeDragStop={release}
            onSelectionStart={() => setHeld("other")}
            onSelectionEnd={release}
            onNodeMouseEnter={(_, node) => hover(node.id)}
            onNodeMouseLeave={leave}
            onEdgeMouseEnter={(_, edge) => hover(edge.id)}
            onEdgeMouseLeave={leave}
            onNodeContextMenu={onNodeContextMenu}
            onEdgeContextMenu={onEdgeContextMenu}
            onSelectionContextMenu={onSelectionContextMenu}
            deleteKeyCode={DELETE_KEYS}
            nodeDragThreshold={CLICK_DISTANCE}
            connectionLineStyle={DRAWN_LINE}
            panOnScroll
            minZoom={ZOOM.min}
            maxZoom={ZOOM.max}
            fitView
            fitViewOptions={FIT_VIEW}
            ariaLabelConfig={ariaLabelConfig}>
            <svg width={0} height={0} aria-hidden>
              <ArrowHeads id={LINE_HEADS} colors={LINE_COLORS} />
            </svg>
            <Zoom flow={view} onFit={() => show(nodes.map((node) => node.position))} onArrange={isArranged ? undefined : arrange} chosen={tool === "select" && nodes.length > 0 ? selectedCount : undefined} />
          </ReactFlow>
          {nodes.length === 0 && (
            <div className={styles.empty}>
              {t("empty.canvas")}
              <button type="button" className="cta-button medium-button" onClick={(event) => askNew(event.currentTarget)}>
                <Plus size={14} aria-hidden /> {t("add.open")}
              </button>
            </div>
          )}
          <div className={canvasStyles.tools}>
            <input type="search" className={canvasStyles.search} value={query} onChange={(event) => setQuery(event.target.value)} placeholder={t("search")} aria-label={t("search")} />
            <CanvasToolbar tool={tool} onChange={setTool} history={history} onAdd={askNew} />
          </div>
          <p className={canvasStyles.legend} style={chosen ? { right: PANEL_ASIDE } : undefined}>
            {kinds.map((kind) => (
              <LegendKind key={kind} kind={kind} />
            ))}
            {edges.some((edge) => !edge.data?.connection) && <span className={canvasStyles.legendDotted}>{t("legend.new")}</span>}
          </p>
          {chosen?.data && from && to && (
            <EdgePanel projectRef={projectRef} flowId={flowId} from={from} to={to} data={chosen.data} onRemove={() => onRemove({ nodes: [], edges: [chosen.id] })} onClose={deselect} />
          )}
        </div>
        <CanvasMenu target={menuTarget} canMerge={canMerge} canSplit={canSplit} onDelete={deleteTarget} onMerge={onMerge} onSplit={onSplit} />
        {picking && (
          <ElementPicker
            projectId={projectId}
            graph={connections.graph}
            edges={connections.edges}
            title={pickedFor ? t(picking.anchor?.way === "in" ? "add.before" : "add.after", { name: pickedFor }) : t("add.title")}
            anchor={anchor}
            present={present}
            at={picking.at}
            submitLabel={(count) => t("add.submit", { count })}
            onPick={add}
            onClose={closePicker}
          />
        )}
      </div>
    </ConnectContext.Provider>
  );
}
