"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import * as Y from "yjs";
import { qk } from "@/api/queryKeys";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import type {
  CreateWorkflowRequest,
  UpdateWorkflowRequest,
  WorkflowPosition,
} from "@core/schemas/workflow";
import {
  createWorkflow,
  deleteWorkflow,
  getServiceDependencies,
  getWorkflowPalette,
  getWorkflowState,
  getWorkflows,
  saveWorkflowCanvas,
  updateWorkflow,
} from "./api";
import {
  addConnector,
  addElement,
  createOwnUndo,
  docFromState,
  graphOf,
  moveElement,
  readCanvas,
  removeConnectors,
  removeElements,
  setConnectorAccess,
  type AccessLevel,
  type NewWorkflowElement,
  type WorkflowGraph,
} from "./doc";

export function useWorkflows(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.workflows(projectId),
    queryFn: projectId ? () => getWorkflows(projectId) : skipToken,
  });
}

export function useWorkflowPalette(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.workflowPalette(projectId),
    queryFn: projectId ? () => getWorkflowPalette(projectId) : skipToken,
  });
}

export function useServiceDependencies(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.serviceDependencies(projectId),
    queryFn: projectId ? () => getServiceDependencies(projectId) : skipToken,
  });
}

export function useWorkflowMutations(projectId: string) {
  const queryClient = useQueryClient();
  // exact: the state queries share the prefix, and refetching one would reset an open canvas.
  const invalidate = () =>
    queryClient.invalidateQueries({ queryKey: qk.workflows(projectId), exact: true });

  const create = useMutation({
    mutationFn: (data: CreateWorkflowRequest) => createWorkflow(projectId, data),
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: (vars: { id: string; data: UpdateWorkflowRequest }) =>
      updateWorkflow(projectId, vars.id, vars.data),
    // Also on error: a save the server only partly applied still changed what is stored.
    onSettled: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteWorkflow(projectId, id),
    onSuccess: async () => {
      await invalidate();
      await queryClient.invalidateQueries({ queryKey: qk.serviceDependencies(projectId) });
    },
  });

  return { create, update, remove };
}

const EMPTY_GRAPH: WorkflowGraph = { elements: [], connectors: [] };

// The canvas is a local copy of the saved one until it is saved.
export function useWorkflowDoc(projectId: string, workflowId: string | undefined) {
  const queryClient = useQueryClient();
  const query = useQuery({
    queryKey: qk.workflowState(projectId, workflowId ?? ""),
    queryFn: workflowId ? () => getWorkflowState(projectId, workflowId) : skipToken,
    // The canvas edits this state locally; a refetch would fight the user's own drag.
    staleTime: Infinity,
  });

  const docRef = useRef<Y.Doc | null>(null);
  const [graph, setGraph] = useState<WorkflowGraph>(EMPTY_GRAPH);
  const [isUnsaved, setIsUnsaved] = useState(false);
  const [isSaving, setIsSaving] = useState(false);
  const [isDiscarding, setIsDiscarding] = useState(false);
  const undoRef = useRef<Y.UndoManager | null>(null);
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });

  useEffect(() => {
    if (!workflowId) return;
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
  }, [query.data, workflowId]);

  const save = useCallback(async () => {
    const doc = docRef.current;
    if (!doc || !workflowId) return;
    setIsSaving(true);
    try {
      await saveWorkflowCanvas(projectId, workflowId, readCanvas(doc));
      setIsUnsaved(false);
      void queryClient.invalidateQueries({ queryKey: qk.serviceDependencies(projectId) });
      void queryClient.invalidateQueries({ queryKey: qk.workflows(projectId), exact: true });
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_WORKFLOW_SAVE_FAILED"));
    } finally {
      setIsSaving(false);
    }
  }, [projectId, workflowId, queryClient]);

  // The saved canvas is loaded again.
  const discard = useCallback(async () => {
    if (!workflowId) return;
    setIsDiscarding(true);
    try {
      await queryClient.resetQueries({ queryKey: qk.workflowState(projectId, workflowId) });
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_WORKFLOW_DISCARD_FAILED"));
    } finally {
      setIsDiscarding(false);
    }
  }, [projectId, workflowId, queryClient]);

  const move = useCallback((id: string, position: WorkflowPosition) => {
    const doc = docRef.current;
    if (doc) moveElement(doc, id, position);
  }, []);

  const add = useCallback((element: NewWorkflowElement) => {
    const doc = docRef.current;
    return doc ? addElement(doc, element) : null;
  }, []);

  const connect = useCallback((originId: string, destinationId: string) => {
    const doc = docRef.current;
    return doc ? addConnector(doc, originId, destinationId) : null;
  }, []);

  const setAccess = useCallback((connectorId: string, access: AccessLevel) => {
    const doc = docRef.current;
    if (doc) setConnectorAccess(doc, connectorId, access);
  }, []);

  const remove = useCallback((ids: { elements: string[]; connectors: string[] }) => {
    const doc = docRef.current;
    if (!doc) return;
    if (ids.connectors.length > 0) removeConnectors(doc, ids.connectors);
    if (ids.elements.length > 0) removeElements(doc, ids.elements);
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
    setAccess,
    remove,
    save,
    discard,
    isUnsaved,
    isSaving,
    isDiscarding,
    isPending: query.isPending,
    error: query.error,
  };
}
