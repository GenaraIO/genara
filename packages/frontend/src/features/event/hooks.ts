"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import { createEvent, deleteEvent, getEventCanDelete, getEvents, updateEvent } from "./api";
import type { CreateEventRequest, UpdateEventRequest } from "@core/schemas/event";

export function useEvents(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.events(projectId),
    queryFn: projectId ? () => getEvents(projectId) : skipToken,
  });
}

export function useEventCanDelete(
  projectId: string | undefined,
  id: string | undefined,
  enabled: boolean,
) {
  return useQuery({
    queryKey: qk.eventCanDelete(projectId, id ?? ""),
    queryFn: projectId && id ? () => getEventCanDelete(projectId, id) : skipToken,
    enabled: enabled && Boolean(projectId && id),
  });
}

export function useEventMutations(projectId: string) {
  const queryClient = useQueryClient();
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: qk.events(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.eventCanDeletePrefix(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.flowPalette(projectId) }),
    ]);

  const create = useMutation({
    mutationFn: (data: CreateEventRequest) => createEvent(projectId, data),
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: (vars: { id: string; data: UpdateEventRequest }) =>
      updateEvent(projectId, vars.id, vars.data),
    // Also on error: a save the server only partly applied still changed what is stored.
    onSettled: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteEvent(projectId, id),
    onSuccess: invalidate,
  });
  // Takes the event's connections and its boxes out of every flow first.
  const removeWithContents = useMutation({
    mutationFn: (vars: { id: string; plan: string }) => deleteEvent(projectId, vars.id, vars.plan),
    onSuccess: invalidate,
    onError: invalidate,
  });

  return { create, update, remove, removeWithContents };
}
