"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import { getModelConnection, removeModelConnection, saveModelConnection } from "./api";

export function useModelConnection() {
  return useQuery({ queryKey: qk.modelConnection, queryFn: getModelConnection });
}

export function useModelConnectionMutations() {
  const queryClient = useQueryClient();
  const refresh = () => queryClient.invalidateQueries({ queryKey: qk.modelConnection });
  return {
    save: useMutation({ mutationFn: saveModelConnection, onSuccess: refresh }),
    remove: useMutation({ mutationFn: removeModelConnection, onSuccess: refresh }),
  };
}
