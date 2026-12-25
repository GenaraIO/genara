"use client";

import { useAccessDraft } from "../../useAccessDraft";
import { useEffect, useState } from "react";
import { ConfirmDialog, ReferencesPanel } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorCode, apiErrorMessage, apiErrorParams } from "@/utils/apiError";
import type { SetManyConnectionsRequest } from "@core/schemas/connection";
import type { CanDeleteResult } from "@core/schemas/reference-check";
import { splitPair, type AccessState } from "../../graph/access";
import type { Graph } from "@/features/graph/model";
import { useConnectionMutations } from "../../hooks";
import { type ConnectionGraph } from "@/features/graph/useConnectionGraph";
import styles from "./ConnectionsFrame.module.scss";

/** The unsaved changes as one request: what is gone is deleted by id, everything else set to its new level. */
function toRequest(graph: Graph, state: AccessState): SetManyConnectionsRequest {
  const set: NonNullable<SetManyConnectionsRequest["set"]> = [];
  const remove: string[] = [];
  for (const [key, level] of Object.entries(state.edits)) {
    const [from, to] = splitPair(key);
    if (level !== "") set.push({ from: graph.ends.get(from)!.ref, to: graph.ends.get(to)!.ref, ...(level === "on" ? {} : { access: level }) });
    else if (state.saved.has(key)) remove.push(state.saved.get(key)!.id);
  }
  return { set, remove };
}

type Blocked = { references: CanDeleteResult["references"]; planHash: string };

export default function SaveBar({ projectId, data }: { projectId: string; data: ConnectionGraph | undefined }) {
  const t = useT("connection");
  const { state, discard, count } = useAccessDraft(projectId, data);
  const { setMany } = useConnectionMutations(projectId);
  // Flows still draw what goes: shown, and confirmed with the plan of that answer.
  const [blocked, setBlocked] = useState<Blocked | null>(null);

  useEffect(() => {
    if (count === 0) return;
    const warn = (event: BeforeUnloadEvent) => event.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [count]);

  if (!data || count === 0) return null;

  const save = async (plan?: string) => {
    try {
      await setMany.mutateAsync({ data: toRequest(data.graph, state), ...(plan ? { plan } : {}) });
      setBlocked(null);
      discard();
      toast.success(translate("connection", "save.done"));
    } catch (e) {
      const params = apiErrorParams(e);
      const code = apiErrorCode(e);
      if ((code === "ERR_CONNECTION_IN_FLOWS" || code === "ERR_DELETE_PLAN_CHANGED") && Array.isArray(params?.references) && typeof params.planHash === "string") {
        setBlocked({ references: params.references as Blocked["references"], planHash: params.planHash });
        return;
      }
      setBlocked(null);
      toast.error(apiErrorMessage(e, "ERR_CLIENT_CONNECTION_SAVE_FAILED"));
    }
  };

  return (
    <>
      <div className={styles.saveBar} role="status">
        <span>{t("save.count", { count })}</span>
        <button type="button" className="secondary-button small-button" onClick={discard} disabled={setMany.isPending}>
          {t("save.discard")}
        </button>
        <button type="button" className="cta-button small-button" onClick={() => save()} disabled={setMany.isPending}>
          {setMany.isPending ? t("saving") : t("save.submit")}
        </button>
      </div>
      {blocked && (
        <ConfirmDialog
          title={t("save.flowsTitle")}
          message={t("save.flowsMessage")}
          confirmLabel={setMany.isPending ? t("saving") : t("save.flowsConfirm")}
          isBusy={setMany.isPending}
          onCancel={() => setBlocked(null)}
          onConfirm={() => save(blocked.planHash)}>
          <ReferencesPanel result={{ canDelete: false, ...blocked }} isLoading={false} />
        </ConfirmDialog>
      )}
    </>
  );
}
