"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Y from "yjs";
import { qk } from "@/api/queryKeys";
import { translate } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { invalidateGraph } from "@/features/connection/hooks";
import type { CreateFlowRequest, FlowPosition, UpdateFlowRequest } from "@core/schemas/flow";
import { createFlow, deleteFlow, getFlowPalette, getFlowState, getFlows, layoutFlow, saveFlowCanvas, updateFlow } from "./api";
import { nextPosition } from "./canvas";
import {
  addEdge,
  addNode,
  createOwnUndo,
  docFromState,
  graphOf,
  mergeNodes,
  moveNode,
  readCanvas,
  removeEdges,
  removeNodes,
  splitNode,
  type ElementRef,
  type FlowGraph,
} from "./doc";

const EMPTY_GRAPH: FlowGraph = { nodes: [], edges: [] };

export function useFlows(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.flows(projectId),
    queryFn: projectId ? () => getFlows(projectId) : skipToken,
  });
}

export function useFlowPalette(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.flowPalette(projectId),
    queryFn: projectId ? () => getFlowPalette(projectId) : skipToken,
  });
}

export function useFlowMutations(projectId: string) {
  const queryClient = useQueryClient();
  // exact: the state queries share the prefix, and refetching one would reset an open canvas.
  const invalidate = () => queryClient.invalidateQueries({ queryKey: qk.flows(projectId), exact: true });

  const create = useMutation({
    mutationFn: async ({ data, shows }: { data: CreateFlowRequest; shows?: ElementRef }) => {
      const flow = await createFlow(projectId, data);
      if (shows) {
        const canvas = { nodes: { [crypto.randomUUID()]: { ref: shows, position: nextPosition(EMPTY_GRAPH) } }, edges: {} };
        // The flow is there either way; trying again would ask for a second one of this name.
        await saveFlowCanvas(projectId, flow.id, canvas).catch((e) => toast.error(apiErrorMessage(e, "ERR_CLIENT_FLOW_SAVE_FAILED")));
      }
      return flow;
    },
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: (vars: { id: string; data: UpdateFlowRequest }) => updateFlow(projectId, vars.id, vars.data),
    // Also on error: a save the server only partly applied still changed what is stored.
    onSettled: invalidate,
  });
  // Its connections stay; only the lists that name the flow change.
  const remove = useMutation({ mutationFn: (id: string) => deleteFlow(projectId, id), onSuccess: () => invalidateGraph(queryClient, projectId) });

  return { create, update, remove };
}

// The canvas is a local copy of the saved one until it is saved.
export function useFlowDoc(projectId: string, flowId: string | undefined) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: qk.flowState(projectId, flowId ?? ""),
    queryFn: flowId ? () => getFlowState(projectId, flowId) : skipToken,
    // The canvas edits this state locally; a refetch would fight the user's own drag.
    staleTime: Infinity,
  });

  const docRef = useRef<Y.Doc | null>(null);
  const [graph, setGraph] = useState<FlowGraph>(EMPTY_GRAPH);
  const [isUnsaved, setIsUnsaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const [isLayingOut, setIsLayingOut] = useState(false);
  const undoRef = useRef<Y.UndoManager | null>(null);
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });

  useEffect(() => {
    if (!flowId) return;
    const local = query.data;
    if (!local) return;

    const doc = docFromState(local);
    docRef.current = doc;
    setGraph(graphOf(doc));
    setIsUnsaved(false);

    let undo: Y.UndoManager | null = null;
    const onHistory = () =>
      setHistory({ canUndo: (undo?.undoStack.length ?? 0) > 0, canRedo: (undo?.redoStack.length ?? 0) > 0 });

    const onUpdate = (_update: Uint8Array, origin: unknown) => {
      setGraph(graphOf(doc));
      if (origin === null || origin === undefined || origin === undo) setIsUnsaved(true);
    };
    doc.on("update", onUpdate);

    // Created after the load, so the saved canvas is not a step anyone can undo.
    undo = createOwnUndo(doc);
    undoRef.current = undo;
    undo.on("stack-item-added", onHistory);
    undo.on("stack-item-popped", onHistory);
    onHistory();

    return () => {
      doc.off("update", onUpdate);
      undoRef.current?.destroy();
      undoRef.current = null;
      doc.destroy();
      docRef.current = null;
    };
  }, [query.data, flowId]);

  const save = useCallback(async () => {
    const doc = docRef.current;
    if (!doc || !flowId) return;
    setIsSaving(true);
    try {
      const { createdConnections } = await saveFlowCanvas(projectId, flowId, readCanvas(doc));
      setIsUnsaved(false);
      toast.success(
        createdConnections > 0
          ? translate("flow", "toast.savedWithConnections", { count: createdConnections })
          : translate("flow", "toast.canvasSaved"),
      );
      await invalidateGraph(queryClient, projectId);
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_FLOW_SAVE_FAILED"));
    } finally {
      setIsSaving(false);
    }
  }, [projectId, flowId, queryClient]);

  // The saved canvas is loaded again.
  const discard = useCallback(async () => {
    if (!flowId) return;
    setIsDiscarding(true);
    try {
      await queryClient.resetQueries({ queryKey: qk.flowState(projectId, flowId) });
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_FLOW_DISCARD_FAILED"));
    } finally {
      setIsDiscarding(false);
    }
  }, [projectId, flowId, queryClient]);

  // Places the saved flow anew on the server, then loads it; edits not saved yet would be lost, so the page asks first.
  const layout = useCallback(async () => {
    if (!flowId) return;
    setIsLayingOut(true);
    try {
      await layoutFlow(projectId, flowId);
      await queryClient.resetQueries({ queryKey: qk.flowState(projectId, flowId) });
      void queryClient.invalidateQueries({ queryKey: qk.flows(projectId), exact: true });
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_FLOW_SAVE_FAILED"));
    } finally {
      setIsLayingOut(false);
    }
  }, [projectId, flowId, queryClient]);

  const withDoc = <T,>(act: (doc: Y.Doc) => T, fallback: T) => {
    const doc = docRef.current;
    return doc ? act(doc) : fallback;
  };

  const move = useCallback((key: string, position: FlowPosition) => void withDoc((doc) => moveNode(doc, key, position), false), []);
  const add = useCallback((ref: ElementRef, position: FlowPosition) => withDoc((doc) => addNode(doc, ref, position), null), []);
  const connect = useCallback((fromNode: string, toNode: string) => withDoc((doc) => addEdge(doc, fromNode, toNode), null), []);
  const merge = useCallback((keys: string[]) => withDoc((doc) => mergeNodes(doc, keys), false), []);
  const split = useCallback((key: string) => withDoc((doc) => splitNode(doc, key), 0), []);

  const remove = useCallback((keys: { nodes: string[]; edges: string[] }) => {
    const doc = docRef.current;
    if (!doc) return;
    if (keys.edges.length > 0) removeEdges(doc, keys.edges);
    if (keys.nodes.length > 0) removeNodes(doc, keys.nodes);
  }, []);

  const undo = useCallback(() => void undoRef.current?.undo(), []);
  const redo = useCallback(() => void undoRef.current?.redo(), []);

  return {
    graph,
    undo,
    redo,
    canUndo: history.canUndo,
    canRedo: history.canRedo,
    move,
    add,
    connect,
    merge,
    split,
    remove,
    save,
    discard,
    layout,
    isUnsaved,
    isSaving,
    isDiscarding,
    isLayingOut,
    isPending: query.isPending,
    error: query.error,
  };
}
