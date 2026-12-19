"use client";

import { useMemo } from "react";
import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import { useCollections } from "@/features/collection";
import { useDataTypes } from "@/features/data-type";
import { useResources } from "@/features/database";
import { useTableMutations, useTables } from "@/features/table";
import type { EnumBody } from "@core/schemas/enum";
import { createEnum, deleteEnum, getEnums, updateEnum } from "./api";
import { buildTableBody, collectEnumSync, settleColumn, type EnumShape } from "./database";
import { collectEnumUses, type EnumUse } from "./model";

export function useEnums(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.enums(projectId),
    queryFn: projectId ? () => getEnums(projectId) : skipToken,
  });
}

export function useEnumMutations(projectId: string) {
  const queryClient = useQueryClient();
  const invalidate = () => {
    void queryClient.invalidateQueries({ queryKey: qk.enums(projectId) });
    void queryClient.invalidateQueries({ queryKey: qk.tables(projectId) });
    void queryClient.invalidateQueries({ queryKey: qk.dataTypes(projectId) });
  };
  const create = useMutation({
    mutationFn: (data: EnumBody) => createEnum(projectId, data),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: (vars: { id: string; data: EnumBody }) => updateEnum(projectId, vars.id, vars.data),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (id: string) => deleteEnum(projectId, id),
    onSuccess: invalidate,
  });
  return { create, update, remove };
}

/** Every enum's uses, read from the project's tables, data types and collections. */
export function useEnumUses(projectId: string, enumIds: string[]): Map<string, EnumUse[]> {
  const { data: tables = [] } = useTables(projectId);
  const { data: dataTypes = [] } = useDataTypes(projectId);
  const { data: collections = [] } = useCollections(projectId);
  const key = enumIds.join(",");
  return useMemo(
    () =>
      new Map(
        key
          .split(",")
          .filter(Boolean)
          .map((id) => [id, collectEnumUses(id, tables, dataTypes, collections)]),
      ),
    [key, tables, dataTypes, collections],
  );
}

/** The modelled tables and databases an enum lives in, and the two writes that keep them in step with it. */
export function useEnumDatabase(projectId: string) {
  const { data: tables = [] } = useTables(projectId);
  const { data: databases = [] } = useResources(projectId, "databases");
  const { replace } = useTableMutations(projectId);

  const link = (tableId: string, columnId: string, enumId: string) => {
    const table = tables.find((each) => each.id === tableId);
    if (!table) return Promise.resolve();
    return replace.mutateAsync({
      id: tableId,
      data: buildTableBody(table, (each) => (each.id === columnId ? { ...each, enumId } : each)),
    });
  };

  // Every table whose columns would strand a value or a type once the enum takes this shape.
  const settle = async (enumId: string, shape: EnumShape) => {
    const values = new Set(shape.members.map((member) => member.value));
    const affected = new Set(
      collectEnumSync(enumId, shape, tables).flatMap((state) =>
        state.issues.map((issue) => issue.tableId),
      ),
    );
    for (const table of tables.filter((each) => affected.has(each.id))) {
      await replace.mutateAsync({
        id: table.id,
        data: buildTableBody(table, (column) => settleColumn(column, enumId, shape.kind, values)),
      });
    }
  };

  const nameDatabase = (id: string) => databases.find((each) => each.id === id)?.name ?? id;

  return { tables, link, settle, nameDatabase, busy: replace.isPending };
}
