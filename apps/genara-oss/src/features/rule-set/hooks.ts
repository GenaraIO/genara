"use client";

import { skipToken, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import {
  attachRuleSetFields,
  createRuleSet,
  deleteRuleSet,
  detachRuleSetField,
  getRuleSetCanDelete,
  getRuleSetFieldCandidates,
  getRuleSets,
  updateRuleSet,
} from "./api";
import type { RuleSetInput, RuleSetPatch } from "./types";

export function useRuleSets(projectId: string | undefined) {
  return useQuery({
    queryKey: qk.ruleSets(projectId),
    queryFn: projectId ? () => getRuleSets(projectId) : skipToken,
  });
}

export function useRuleSetFieldCandidates(projectId: string | undefined, enabled = true) {
  return useQuery({
    queryKey: qk.ruleSetFieldCandidates(projectId),
    queryFn: projectId ? () => getRuleSetFieldCandidates(projectId) : skipToken,
    enabled: enabled && Boolean(projectId),
  });
}

// Enabled only while the delete confirmation is open: the reference scan is not free.
export function useRuleSetCanDelete(projectId: string | undefined, id: string | undefined, enabled: boolean) {
  return useQuery({
    queryKey: qk.ruleSetCanDelete(projectId, id ?? ""),
    queryFn: projectId && id ? () => getRuleSetCanDelete(projectId, id) : skipToken,
    enabled: enabled && Boolean(projectId && id),
  });
}

export function useRuleSetMutations(projectId: string) {
  const queryClient = useQueryClient();
  // Usage lives on the fields, so every change can alter what the data type screens show.
  const invalidate = () =>
    Promise.all([
      queryClient.invalidateQueries({ queryKey: qk.ruleSets(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.dataTypes(projectId) }),
      queryClient.invalidateQueries({ queryKey: qk.ruleSetCanDeletePrefix(projectId) }),
    ]);

  const create = useMutation({
    mutationFn: (data: RuleSetInput) => createRuleSet(projectId, data),
    onSuccess: invalidate,
  });

  const update = useMutation({
    mutationFn: (vars: { id: string; data: RuleSetPatch }) =>
      updateRuleSet(projectId, vars.id, vars.data),
    onSuccess: invalidate,
  });

  const remove = useMutation({
    mutationFn: (id: string) => deleteRuleSet(projectId, id),
    onSuccess: invalidate,
  });

  const attach = useMutation({
    mutationFn: (vars: { id: string; fieldIds: string[] }) =>
      attachRuleSetFields(projectId, vars.id, vars.fieldIds),
    onSuccess: invalidate,
  });

  const detach = useMutation({
    mutationFn: (vars: { id: string; fieldId: string }) =>
      detachRuleSetField(projectId, vars.id, vars.fieldId),
    onSuccess: invalidate,
  });

  return { create, update, remove, attach, detach };
}
