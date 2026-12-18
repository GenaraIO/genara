"use client";

import { useCallback, useMemo } from "react";
import { useDataTypes } from "@/features/data-type";
import { useProject, useProjectActivity, useProjectId } from "@/features/project";
import { translate } from "@/i18n";

// history-service's own upper bound for one feed page; every history view shares this query.
export const HISTORY_FEED_LIMIT = 500;

export type ActorView = { label: string; isSelf: boolean };

export function useHistoryFeed() {
  const projectId = useProjectId();
  const { data: project } = useProject(projectId);
  const { data = [], isLoading, isError } = useProjectActivity(projectId, { limit: HISTORY_FEED_LIMIT });
  const { data: dataTypes = [] } = useDataTypes(projectId);

  const entries = useMemo(
    () => [...data].sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()),
    [data],
  );

  const actorIds = useMemo(
    () => [...new Set(entries.map((entry) => entry.actorId).filter((id): id is string => Boolean(id)))],
    [entries],
  );
  const actorOf = useCallback(
    (actorId: string | null): ActorView => {
      if (!actorId) return { label: translate("history", "actor.system"), isSelf: false };
      // history-service pseudonymises a deleted account's entries to this literal id.
      if (actorId === "deleted-user") return { label: translate("history", "actor.deleted"), isSelf: false };
      return { label: translate("history", "row.you"), isSelf: true };
    },
    [],
  );

  const typeNamesById = useMemo(() => new Map(dataTypes.map((dt) => [dt.id, dt.name])), [dataTypes]);
  const resolveTypeName = useCallback((id: string) => typeNamesById.get(id) ?? id, [typeNamesById]);

  return {
    projectId,
    projectName: project?.name,
    entries,
    actorIds,
    isLoading,
    isError,
    isTruncated: data.length >= HISTORY_FEED_LIMIT,
    actorOf,
    resolveTypeName,
  };
}
