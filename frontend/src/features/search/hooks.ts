"use client";

import { skipToken, useQuery } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import { search } from "./api";

export function useSearch(projectId: string | undefined, query: string) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: qk.search(projectId, trimmed),
    queryFn: projectId && trimmed ? () => search(projectId, trimmed) : skipToken,
    placeholderData: (previous) => previous,
  });
}
