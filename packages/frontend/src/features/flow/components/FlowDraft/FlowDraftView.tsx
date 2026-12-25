"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { GitBranch, Save, Trash2 } from "lucide-react";
import { ConfirmDialog, ErrorState, LoadingScreen } from "@/components/ui";
import { useConnectionGraph } from "@/features/graph/useConnectionGraph";
import { useT } from "@/i18n";
import { isEmptyDraft, useFlowDraftStore } from "@/store/flowDraftStore";
import { toast } from "@/store/toastStore";
import { apiErrorCode, apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { useDraftDoc, useFlows } from "../../hooks";
import { suggestFlowName } from "../../suggestName";
import { useFlowDrafts } from "../../useFlowDrafts";
import FlowEditor, { BackToFlows } from "../FlowEditor/FlowEditor";
import styles from "../FlowEditor/FlowEditor.module.scss";

type Props = { projectId: string; projectRef: ProjectRef; draftId: string };

/** A new flow before it is saved: it has its page, its name and its cards from the start. */
export default function FlowDraftView({ projectId, projectRef, draftId }: Props) {
  const t = useT("flow");
  const router = useRouter();
  const flows = useFlows(projectId);
  const connections = useConnectionGraph(projectId);
  const { draft, change, save, isSaving, ...canvas } = useDraftDoc(projectId, draftId);
  const { drafts, drop } = useFlowDrafts(projectId, projectRef);
  const [nameError, setNameError] = useState<string>();
  const [isLeaving, setIsLeaving] = useState(false);
  const [discarding, setDiscarding] = useState(false);

  if (isLeaving || flows.isPending) return <LoadingScreen />;
  if (!draft)
    return (
      <div className={styles.page}>
        <BackToFlows projectRef={projectRef} />
        <ErrorState icon={<GitBranch size={22} />} title={t("draft.gone")} description={t("draft.goneText")} />
      </div>
    );

  const taken = [...(flows.data ?? []).filter((flow) => flow.id !== draft.flowId).map((flow) => flow.name), ...drafts.flatMap((other) => (other.id !== draft.id && other.name ? [other.name] : []))];
  const name = draft.name ?? (connections.data ? suggestFlowName(canvas.graph, connections.data.graph, taken, draft.about) : "");

  const leave = (href: string) => {
    setIsLeaving(true);
    drop(draft.id);
    router.replace(href);
  };
  const submit = async () => {
    setNameError(undefined);
    try {
      const flow = await save(name.trim());
      if (flow) leave(ROUTES.projectFlow(projectRef, flow.name));
    } catch (e) {
      const ofName = apiErrorCode(e) === "ERR_FLOW_NAME_EXISTS" ? apiErrorMessage(e, "ERR_CLIENT_FLOW_CREATE_FAILED") : apiFieldErrors(e).name;
      if (ofName) setNameError(ofName);
      // The flow is there by now when only its canvas was refused; saving again goes on from there.
      else toast.error(apiErrorMessage(e, useFlowDraftStore.getState().drafts[draft.id]?.flowId ? "ERR_CLIENT_FLOW_SAVE_FAILED" : "ERR_CLIENT_FLOW_CREATE_FAILED"));
    }
  };
  const discard = () => leave(ROUTES.projectFlows(projectRef));

  return (
    <>
      <FlowEditor
        projectId={projectId}
        projectRef={projectRef}
        live
        name={name}
        nameError={nameError}
        description={draft.description}
        onName={(value) => {
          setNameError(undefined);
          // Emptied, it is suggested again.
          change({ name: value || undefined });
        }}
        onDescription={(description) => change({ description })}
        badge={
          <span className={styles.badge} title={t("draft.hint")}>
            {t("draft.badge")}
          </span>
        }
        actions={
          <>
            <button type="button" className="secondary-button medium-button" onClick={() => (isEmptyDraft(draft) ? discard() : setDiscarding(true))} disabled={isSaving}>
              <Trash2 size={14} aria-hidden /> {t("draft.discard")}
            </button>
            <button type="button" className="cta-button medium-button" onClick={() => void submit()} disabled={isSaving || canvas.isPending || !name.trim()}>
              <Save size={14} aria-hidden /> {isSaving ? t("saving") : t("draft.save")}
            </button>
          </>
        }
        canvas={canvas}
        connections={connections}
      />
      {discarding && <ConfirmDialog title={t("draft.discardTitle", { name })} message={t("draft.discardMessage")} confirmLabel={t("draft.discard")} onCancel={() => setDiscarding(false)} onConfirm={discard} />}
    </>
  );
}
