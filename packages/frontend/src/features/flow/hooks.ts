"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Y from "yjs";
import { qk } from "@/api/queryKeys";
import { translate } from "@/i18n";
import { useFlowDraftStore } from "@/store/flowDraftStore";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { refreshElements } from "@/api/refreshElements";
import type { CreateFlowRequest, FlowPosition, FlowResponse, UpdateFlowRequest } from "@core/schemas/flow";
import { createFlow, deleteFlow, getFlowState, getFlows, saveFlowCanvas, updateFlow } from "./api";
import { arrangeFlow, isUntouched } from "./arrange";
import {
  addEdge,
  createOwnUndo,
  docFromCanvas,
  docFromState,
  graphOf,
  insertStep,
  mergeNodes,
  moveNode,
  placeNodes,
  readCanvas,
  removeEdges,
  removeNodes,
  splitNode,
  type FlowGraph,
} from "./doc";
import { planSeed, type FlowStep } from "./seed";

const EMPTY_GRAPH: FlowGraph = { nodes: [], edges: [] };

export function useFlows(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.flows(projectId),
    queryFn: projectId ? () => getFlows(projectId) : skipToken,
  });
}

export function useFlowMutations(projectId: string) {
  const queryClient = useQueryClient();
  // exact: the state queries share the prefix, and refetching one would reset an open canvas.
  const invalidate = () => queryClient.invalidateQueries({ queryKey: qk.flows(projectId), exact: true });

  const create = useMutation({
    mutationFn: (data: CreateFlowRequest) => createFlow(projectId, data),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: (vars: { id: string; data: UpdateFlowRequest }) => updateFlow(projectId, vars.id, vars.data),
    // Also on error: a save the server only partly applied still changed what is stored.
    onSettled: invalidate,
  });
  // Its connections stay; only the lists that name the flow change.
  const remove = useMutation({ mutationFn: (id: string) => deleteFlow(projectId, id), onSuccess: () => refreshElements(queryClient, projectId) });

  return { create, update, remove };
}

type Opened = { doc: Y.Doc; /** It differs from what is stored, though nobody has touched it here. */ isUnsaved: boolean };

/** A canvas somebody edits: a document of its own, with its steps to undo. `open` is asked again when the source changes. */
function useCanvasDoc(source: unknown, open: () => Opened, onEdit: (doc: Y.Doc) => void) {
  const docRef = useRef<Y.Doc | null>(null);
  const undoRef = useRef<Y.UndoManager | null>(null);
  const [graph, setGraph] = useState<FlowGraph | null>(null);
  const [isUnsaved, setIsUnsaved] = useState(false);
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  const latest = useRef({ open, onEdit });
  useEffect(() => {
    latest.current = { open, onEdit };
  });

  useEffect(() => {
    if (source === undefined) return;
    const { doc, isUnsaved: differs } = latest.current.open();
    docRef.current = doc;
    setGraph(graphOf(doc));
    setIsUnsaved(differs);

    // Created after the load, so what was there is no step anyone can undo.
    const undo = createOwnUndo(doc);
    undoRef.current = undo;
    const onHistory = () => setHistory({ canUndo: undo.undoStack.length > 0, canRedo: undo.redoStack.length > 0 });
    undo.on("stack-item-added", onHistory);
    undo.on("stack-item-popped", onHistory);
    onHistory();
    const onUpdate = () => {
      setGraph(graphOf(doc));
      setIsUnsaved(true);
      latest.current.onEdit(doc);
    };
    doc.on("update", onUpdate);

    return () => {
      doc.off("update", onUpdate);
      undo.destroy();
      undoRef.current = null;
      doc.destroy();
      docRef.current = null;
    };
  }, [source]);

  const steps = useMemo(() => {
    const act = (change: (doc: Y.Doc) => void) => {
      if (docRef.current) change(docRef.current);
    };
    // Its own step to undo, not a part of the drag before it.
    const step = (change: (doc: Y.Doc) => void) => {
      undoRef.current?.stopCapturing();
      act(change);
    };
    const arrange = (doc: Y.Doc) => placeNodes(doc, arrangeFlow(graphOf(doc)).positions);
    return {
      move: (key: string, position: FlowPosition) => act((doc) => moveNode(doc, key, position)),
      arrange: () => step(arrange),
      /** `inPlace`: everything stood where the picture places it, so it does again with what is new. */
      insert: (added: FlowStep, inPlace: boolean) =>
        step((doc) =>
          doc.transact(() => {
            insertStep(doc, added);
            if (inPlace) arrange(doc);
          }),
        ),
      connect: (fromNode: string, toNode: string) => step((doc) => addEdge(doc, fromNode, toNode)),
      merge: (keys: string[]) => step((doc) => mergeNodes(doc, keys)),
      split: (key: string) => step((doc) => splitNode(doc, key)),
      remove: ({ nodes, edges }: { nodes: string[]; edges: string[] }) =>
        step((doc) => {
          if (edges.length > 0) removeEdges(doc, edges);
          if (nodes.length > 0) removeNodes(doc, nodes);
        }),
      undo: () => void undoRef.current?.undo(),
      redo: () => void undoRef.current?.redo(),
    };
  }, []);

  return { docRef, graph: graph ?? EMPTY_GRAPH, isPending: graph === null, isUnsaved, setIsUnsaved, ...history, ...steps };
}

export type CanvasDoc = Omit<ReturnType<typeof useCanvasDoc>, "docRef" | "setIsUnsaved">;

const say = (createdConnections: number) =>
  toast.success(createdConnections > 0 ? translate("flow", "toast.savedWithConnections", { count: createdConnections }) : translate("flow", "toast.canvasSaved"));

/** The canvas of a saved flow: a local copy until it is saved. What was sent to it from elsewhere lies on it already. */
export function useFlowDoc(projectId: string, flowId: string | undefined) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: qk.flowState(projectId, flowId ?? ""),
    queryFn: flowId ? () => getFlowState(projectId, flowId) : skipToken,
    // The canvas edits this state locally; a refetch would fight the user's own drag.
    staleTime: Infinity,
    // Opened again, it shows what is stored then.
    gcTime: 0,
  });
  const [isSaving, setIsSaving] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const sow = useFlowDraftStore((state) => state.sow);

  const { docRef, setIsUnsaved, ...canvas } = useCanvasDoc(
    query.data,
    () => {
      const doc = docFromState(query.data!);
      // A flow nobody has arranged opens as the connections graph would draw it. That is no edit: nothing is unsaved by it.
      const saved = graphOf(doc);
      const inPlace = isUntouched(saved);
      const seed = flowId ? useFlowDraftStore.getState().seeds[flowId] : undefined;
      const step = seed && planSeed(saved, seed);
      if (step) insertStep(doc, step);
      if (inPlace) placeNodes(doc, arrangeFlow(graphOf(doc)).positions);
      return { doc, isUnsaved: step !== undefined && step.nodes.length + step.edges.length > 0 };
    },
    () => flowId && sow(flowId, undefined),
  );

  const save = async () => {
    const doc = docRef.current;
    if (!doc || !flowId) return;
    setIsSaving(true);
    try {
      const { createdConnections } = await saveFlowCanvas(projectId, flowId, readCanvas(doc));
      setIsUnsaved(false);
      sow(flowId, undefined);
      say(createdConnections);
      await refreshElements(queryClient, projectId);
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_FLOW_SAVE_FAILED"));
    } finally {
      setIsSaving(false);
    }
  };

  // The saved canvas is loaded again.
  const discard = async () => {
    if (!flowId) return;
    setIsDiscarding(true);
    try {
      sow(flowId, undefined);
      await queryClient.resetQueries({ queryKey: qk.flowState(projectId, flowId) });
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_FLOW_DISCARD_FAILED"));
    } finally {
      setIsDiscarding(false);
    }
  };

  return { ...canvas, save, discard, isSaving, isDiscarding };
}

/** A flow that is not saved yet. Every step is kept in the browser; saving makes it a flow of the project. */
export function useDraftDoc(projectId: string, draftId: string) {
  const queryClient = useQueryClient();
  const draft = useFlowDraftStore((state) => (state.drafts[draftId]?.projectId === projectId ? state.drafts[draftId] : undefined));
  const change = useFlowDraftStore((state) => state.change);
  const [isSaving, setIsSaving] = useState(false);
  const { docRef, setIsUnsaved: _, ...canvas } = useCanvasDoc(
    draft?.id,
    () => ({ doc: docFromCanvas(useFlowDraftStore.getState().drafts[draftId]!.canvas), isUnsaved: true }),
    (doc) => change(draftId, { canvas: readCanvas(doc) }),
  );

  /** Gives the flow it became, or throws what kept it from being created. */
  const save = async (name: string): Promise<FlowResponse | undefined> => {
    const doc = docRef.current;
    if (!doc || !draft) return undefined;
    setIsSaving(true);
    try {
      const details = { name, description: draft.description.trim() };
      const flow = draft.flowId ? await updateFlow(projectId, draft.flowId, details) : await createFlow(projectId, details);
      change(draftId, { flowId: flow.id });
      const { createdConnections } = await saveFlowCanvas(projectId, flow.id, readCanvas(doc));
      say(createdConnections);
      return flow;
    } finally {
      await refreshElements(queryClient, projectId);
      setIsSaving(false);
    }
  };

  return { draft, ...canvas, change: (value: Parameters<typeof change>[1]) => change(draftId, value), save, isSaving };
}
