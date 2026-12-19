"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { bulkSetAccess, deleteAccessEntry, getAccessMatrix, upsertAccessEntry } from "./api";
import { applyAccess } from "./model";
import type { AccessActorType, AccessMatrixActor, AccessMatrixResponse } from "@core/schemas/access-control";

export type SetAccess = (endpointIds: string[], actor: AccessMatrixActor, allowed: boolean) => void;

export function useAccessMatrix(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.accessMatrix(projectId),
    queryFn: projectId ? () => getAccessMatrix(projectId) : skipToken,
  });
}

export interface SetAccessInput {
  endpointIds: string[];
  actorType: AccessActorType;
  actorRef: string;
  allowed: boolean;
}

export function useAccessControlMutations(projectId: string) {
  const queryClient = useQueryClient();
  const key = qk.accessMatrix(projectId);
  const invalidate = () => queryClient.invalidateQueries({ queryKey: key });

  const setAccess = useMutation({
    mutationFn: async ({ endpointIds, ...rest }: SetAccessInput): Promise<void> => {
      if (endpointIds.length === 1) {
        await upsertAccessEntry(projectId, { endpointId: endpointIds[0], ...rest });
      } else {
        await bulkSetAccess(projectId, { endpointIds, ...rest });
      }
    },
    onMutate: async (input) => {
      await queryClient.cancelQueries({ queryKey: key });
      const previous = queryClient.getQueryData<AccessMatrixResponse>(key);
      if (previous) {
        queryClient.setQueryData(
          key,
          applyAccess(previous, input.endpointIds, input.actorType, input.actorRef, input.allowed),
        );
      }
      return { previous };
    },
    onError: (e, _input, context) => {
      if (context?.previous) queryClient.setQueryData(key, context.previous);
      toast.error(apiErrorMessage(e, "ERR_CLIENT_ACCESS_SAVE_FAILED"));
    },
    onSettled: invalidate,
  });

  const removeEntry = useMutation({
    mutationFn: (id: string) => deleteAccessEntry(projectId, id),
    onSuccess: invalidate,
  });

  return { setAccess, removeEntry };
}
