"use client";

import { useMemo } from "react";
import { useRouter } from "next/navigation";
import { isEmptyDraft, useFlowDraftStore, type FlowDraft } from "@/store/flowDraftStore";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { canvasOfSeed, graphOfCanvas, planSeed, withStep, type FlowSeed } from "./seed";

const NOTHING: FlowSeed = { refs: [], pairs: [] };

/** The flows somebody is drawing in this project, and the ways to bring something onto one. Each way ends on its page. */
export function useFlowDrafts(projectId: string, projectRef: ProjectRef) {
  const router = useRouter();
  const all = useFlowDraftStore((state) => state.drafts);
  const { start, change, drop, sow } = useFlowDraftStore.getState();
  const drafts = useMemo(() => Object.values(all).filter((draft) => draft.projectId === projectId && !isEmptyDraft(draft)), [all, projectId]);
  const open = (id: string) => router.push(ROUTES.projectFlowDraft(projectRef, id));

  return {
    drafts,
    drop,
    /** Opens a new flow that shows the seed already. `about` names it when it is about a whole service or workload. */
    create: (seed: FlowSeed = NOTHING, about?: string) => {
      const draft: FlowDraft = { id: crypto.randomUUID(), projectId, description: "", canvas: canvasOfSeed(seed), ...(about ? { about } : {}) };
      start(draft);
      open(draft.id);
    },
    addToDraft: (id: string, seed: FlowSeed) => {
      const draft = all[id];
      if (!draft) return;
      change(id, { canvas: withStep(draft.canvas, planSeed(graphOfCanvas(draft.canvas), seed)) });
      open(id);
    },
    /** It lies on the canvas there and is saved there. */
    addToFlow: (flow: { id: string; name: string }, seed: FlowSeed) => {
      sow(flow.id, seed);
      router.push(ROUTES.projectFlow(projectRef, flow.name));
    },
  };
}
