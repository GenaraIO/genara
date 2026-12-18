import { create } from "zustand";

export type FlowNode = {
  id: string;
  type: string;
  x: number; // world coords
  y: number; // world coords
  data?: { label?: string };
};

export type FlowEdge = {
  id: string;
  source: string;
  target: string;
};

export type ConnectionDraft = {
  fromNodeId: string;
  startX: number;
  startY: number;
  pointerX: number;
  pointerY: number;
} | null;

type PanZoom = {
  x: number;
  y: number;
  scale: number;
};

interface FlowState {
  nodes: FlowNode[];
  edges: FlowEdge[];
  selectedNodeIds: Set<string>;
  panZoom: PanZoom;
  connectionDraft: ConnectionDraft;
  addNode: (partial?: Partial<FlowNode>) => FlowNode;
  updateNodePosition: (id: string, x: number, y: number) => void;
  setPan: (x: number, y: number) => void;
  setScale: (scale: number, centerX?: number, centerY?: number) => void;
  startConnection: (nodeId: string, startX: number, startY: number) => void;
  updateConnectionPointer: (x: number, y: number) => void;
  completeConnection: (targetNodeId: string) => void;
  cancelConnection: () => void;
  selectSingle: (nodeId: string) => void;
  clearSelection: () => void;
  removeNode: (id: string) => void;
  removeEdge: (id: string) => void;
  insertNodeOnEdge: (edgeId: string) => FlowNode | null;
}

const genId = () =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? (crypto as any).randomUUID()
    : Math.random().toString(36).slice(2, 10);

export const useFlowStore = create<FlowState>((set, get) => ({
  // Fixed ids, not genId(): random ones would mismatch on hydration.
  nodes: [
    { id: "start", type: "default", x: 100, y: 100, data: { label: "Start" } },
    { id: "task", type: "default", x: 400, y: 260, data: { label: "Task" } },
  ],
  edges: [],
  selectedNodeIds: new Set(),
  panZoom: { x: 0, y: 0, scale: 1 },
  connectionDraft: null,
  addNode: (partial = {}) => {
    const node: FlowNode = {
      id: genId(),
      type: partial.type || "default",
      x: partial.x ?? 0,
      y: partial.y ?? 0,
      data: partial.data || { label: "Node" },
    };
    set((state) => ({ nodes: [...state.nodes, node] }));
    return node;
  },
  updateNodePosition: (id, x, y) => {
    set((state) => ({
      nodes: state.nodes.map((n) => (n.id === id ? { ...n, x, y } : n)),
    }));
  },
  setPan: (x, y) => set((state) => ({ panZoom: { ...state.panZoom, x, y } })),
  setScale: (scale, centerX, centerY) => {
    const { panZoom } = get();
    // Zoom around pointer (centerX, centerY are screen coords)
    if (centerX != null && centerY != null) {
      const prevScale = panZoom.scale;
      const dx = centerX - panZoom.x;
      const dy = centerY - panZoom.y;
      const factor = scale / prevScale;
      const newX = centerX - dx * factor;
      const newY = centerY - dy * factor;
      set({ panZoom: { x: newX, y: newY, scale } });
    } else {
      set({ panZoom: { ...panZoom, scale } });
    }
  },
  startConnection: (nodeId, startX, startY) => {
    set({
      connectionDraft: {
        fromNodeId: nodeId,
        startX,
        startY,
        pointerX: startX,
        pointerY: startY,
      },
    });
  },
  updateConnectionPointer: (x, y) => {
    set((state) =>
      state.connectionDraft
        ? { connectionDraft: { ...state.connectionDraft, pointerX: x, pointerY: y } }
        : { connectionDraft: null }
    );
  },
  completeConnection: (targetNodeId) => {
    const { connectionDraft, edges } = get();
    if (!connectionDraft) return;
    if (connectionDraft.fromNodeId === targetNodeId) {
      set({ connectionDraft: null });
      return;
    }
    const exists = edges.some(
      (e) => e.source === connectionDraft.fromNodeId && e.target === targetNodeId
    );
    if (!exists) {
      set({
        edges: [
          ...edges,
          { id: genId(), source: connectionDraft.fromNodeId, target: targetNodeId },
        ],
        connectionDraft: null,
      });
    } else {
      set({ connectionDraft: null });
    }
  },
  cancelConnection: () => set({ connectionDraft: null }),
  selectSingle: (nodeId) => set({ selectedNodeIds: new Set([nodeId]) }),
  clearSelection: () => set({ selectedNodeIds: new Set() }),
  removeNode: (id) => {
    set((state) => ({
      nodes: state.nodes.filter((n) => n.id !== id),
      edges: state.edges.filter((e) => e.source !== id && e.target !== id),
    }));
  },
  removeEdge: (id) => set((state) => ({ edges: state.edges.filter((e) => e.id !== id) })),
  insertNodeOnEdge: (edgeId) => {
    const { edges, nodes } = get();
    const edge = edges.find((e) => e.id === edgeId);
    if (!edge) return null;
    const source = nodes.find((n) => n.id === edge.source);
    const target = nodes.find((n) => n.id === edge.target);
    if (!source || !target) return null;
    // Port offsets mirror the canvas node size (width 180, vertical center ~30).
    const sx = source.x + 180;
    const sy = source.y + 30;
    const tx = target.x;
    const ty = target.y + 30;
    const midX = (sx + tx) / 2;
    const midY = (sy + ty) / 2;
    const newNode: FlowNode = {
      id: genId(),
      type: "default",
      x: midX - 70,
      y: midY - 20,
      data: { label: "New" },
    };
    const first: FlowEdge = { id: genId(), source: edge.source, target: newNode.id };
    const second: FlowEdge = { id: genId(), source: newNode.id, target: edge.target };
    set({
      nodes: [...nodes, newNode],
      edges: [...edges.filter((e) => e.id !== edgeId), first, second],
      selectedNodeIds: new Set([newNode.id]),
    });
    return newNode;
  },
}));
