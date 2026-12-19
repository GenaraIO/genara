"use client";

import { useEffect, useState } from "react";
import {
  keepPreviousData,
  skipToken,
  useMutation,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import type {
  CreateTableRequest,
  TableBody,
  TableDesignDraft,
  TableDesignHint,
} from "@core/schemas/table";
import {
  checkTableDesignHints,
  createTable,
  deleteTable,
  getTableCanDelete,
  getTableDesignHints,
  getTables,
  replaceTable,
} from "./api";
import { toDesignHint, type DesignHint } from "./design-hints";

const NO_HINTS: DesignHint[] = [];
// Typing pauses this long before the draft goes to the server for judgment.
const DRAFT_PAUSE_MS = 400;
const toDesignHints = (hints: TableDesignHint[]) => hints.map(toDesignHint);

export function useTables(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.tables(projectId),
    queryFn: projectId ? () => getTables(projectId) : skipToken,
  });
}

// Every hint of the saved tables, as the server sends them; shares its cache with the counts below.
export function useTableDesignHints(projectId: string | undefined) {
  return useQuery({
    queryKey: [...qk.tables(projectId), "design-hints"],
    queryFn: projectId ? () => getTableDesignHints(projectId) : skipToken,
  });
}

// Hints of the saved tables, counted per table id; under the tables key, so every table change refreshes them.
export function useTableHintCounts(projectId: string | undefined) {
  return useQuery({
    queryKey: [...qk.tables(projectId), "design-hints"],
    queryFn: projectId ? () => getTableDesignHints(projectId) : skipToken,
    select: (hints) => {
      const counts = new Map<string, number>();
      for (const hint of hints) counts.set(hint.tableId, (counts.get(hint.tableId) ?? 0) + 1);
      return counts;
    },
  });
}

// The hints of one table as typed, judged by the server against the saved state of the others. The draft must keep its identity between renders.
export function useDraftDesignHints(projectId: string, draft: TableDesignDraft): DesignHint[] {
  const [settled, setSettled] = useState(draft);
  useEffect(() => {
    const timer = setTimeout(() => setSettled(draft), DRAFT_PAUSE_MS);
    return () => clearTimeout(timer);
  }, [draft]);
  const { data } = useQuery({
    queryKey: [...qk.tables(projectId), "design-hints", "draft", settled],
    queryFn: () => checkTableDesignHints(projectId, settled),
    placeholderData: keepPreviousData,
    select: toDesignHints,
  });
  return data ?? NO_HINTS;
}

// Enabled only while the delete confirmation is open: the reference scan is not free.
export function useTableCanDelete(projectId: string | undefined, id: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: qk.tableCanDelete(projectId, id ?? ""),
    queryFn: projectId && id ? () => getTableCanDelete(projectId, id) : skipToken,
    enabled: enabled && Boolean(projectId && id),
  });
}

export function useTableMutations(projectId: string) {
  const queryClient = useQueryClient();
  // A saved table can start or stop pointing at another one and fills or empties its database, so the delete checks of both go stale.
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: qk.tables(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.tableCanDeletePrefix(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.databaseCanDeletePrefix(projectId) }),
    ]);
  const create = useMutation({
    mutationFn: (data: CreateTableRequest) => createTable(projectId, data),
    onSuccess: invalidate,
  });
  const replace = useMutation({
    mutationFn: (vars: { id: string; data: TableBody }) =>
      replaceTable(projectId, vars.id, vars.data),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteTable(projectId, id),
    onSuccess: invalidate,
  });
  // Cuts the foreign keys of other tables that point at the table; those tables stay.
  const removeWithContents = useMutation({
    mutationFn: (vars: { id: string; plan: string }) => deleteTable(projectId, vars.id, vars.plan),
    onSuccess: invalidate,
    onError: invalidate,
  });
  return { create, replace, remove, removeWithContents };
}
