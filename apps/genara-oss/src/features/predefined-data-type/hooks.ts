"use client";

import { useCallback, useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import { getPredefinedDataTypes } from "./api";
import type { PredefinedDataType } from "./types";

const NO_TYPES: PredefinedDataType[] = [];

// Cached forever: the set of predefined types never changes at runtime.
export function usePredefinedTypes() {
  const { data } = useQuery({
    queryKey: qk.predefinedTypes,
    queryFn: getPredefinedDataTypes,
    staleTime: Infinity,
  });
  const types = data ?? NO_TYPES;

  // The UI carries lowercase values ("string"); only the labels come from the backend.
  const fieldTypeOptions = useMemo(
    () =>
      types.map((t) => ({
        label: t.label,
        value: t.name.toLowerCase(),
        description: t.description ?? undefined,
      })),
    [types],
  );

  const isReservedName = useCallback(
    (name: string) => {
      const needle = name.trim().toLowerCase();
      return types.some((t) => t.name.toLowerCase() === needle);
    },
    [types],
  );

  return { types, fieldTypeOptions, isReservedName };
}
