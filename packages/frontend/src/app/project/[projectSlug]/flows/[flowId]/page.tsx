"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { GitBranch, RotateCcw, Save, Trash2 } from "lucide-react";
import { BackToFlows, DeleteFlowDialog, FlowEditor, useFlowDoc, useFlowMutations, useFlows } from "@/features/flow";
import { useConnectionGraph } from "@/features/graph/useConnectionGraph";
import { useProjectAddress, useProjectId } from "@/features/project";
import { ConfirmDialog, ErrorState, LoadingScreen } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorCode, apiErrorMessage, apiFieldErrors } from "@/utils/apiError";
import { useAppRouter } from "@/utils/router";
import { ROUTES } from "@/utils/routes";
import { useNamedEntity } from "@/utils/useNamedEntity";
import type { UpdateFlowRequest } from "@core/schemas/flow";
import styles from "./page.module.scss";

export default function FlowDetailPage() {
  const { projectSlug, flowId } = useParams<{ projectSlug: string; flowId: string }>();
  const t = useT("pages");
  const router = useAppRouter();
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  const { data: flows, isPending, error } = useFlows(projectId);
  const connections = useConnectionGraph(projectId);
  const { update } = useFlowMutations(projectId);
  const [dialog, setDialog] = useState<"delete" | "discard" | null>(null);
  const [nameError, setNameError] = useState<string>();

  const flow = useNamedEntity(flows, flowId, (name) => ROUTES.projectFlow(ref, name)) ?? null;
  const { save, discard, isSaving, isDiscarding, ...canvas } = useFlowDoc(projectId, flow?.id);
  const close = () => setDialog(null);

  if (isPending) return <LoadingScreen />;

  if (error || !flow) {
    return (
      <div className={styles.container}>
        <BackToFlows projectRef={ref} />
        <ErrorState
          icon={<GitBranch size={22} />}
          title={t("flow.title")}
          description={errorText(error ? "ERR_CLIENT_FLOW_LOAD_FAILED" : "ERR_FLOW_NOT_FOUND")}
          tone="danger"
        />
      </div>
    );
  }

  const change = async (data: UpdateFlowRequest): Promise<boolean> => {
    setNameError(undefined);
    try {
      await update.mutateAsync({ id: flow.id, data });
      return true;
    } catch (e) {
      const ofName = apiErrorCode(e) === "ERR_FLOW_NAME_EXISTS" ? apiErrorMessage(e, "ERR_CLIENT_FLOW_UPDATE_FAILED") : apiFieldErrors(e).name;
      if (ofName) setNameError(ofName);
      else toast.error(apiErrorMessage(e, "ERR_CLIENT_FLOW_UPDATE_FAILED"));
      return false;
    }
  };
  const isBusy = isSaving || isDiscarding;

  return (
    <>
      <FlowEditor
        projectId={projectId}
        projectRef={ref}
        flowId={flow.id}
        name={flow.name}
        nameError={nameError}
        description={flow.description}
        // A flow keeps its name when the field is left empty.
        onName={(name) => (name ? change({ name }) : undefined)}
        onDescription={(description) => change({ description })}
        actions={
          <>
            {canvas.isUnsaved && (
              <>
                <span className={styles.unsaved}>{t("flow.unsaved")}</span>
                <button type="button" className="secondary-button medium-button" onClick={() => setDialog("discard")} disabled={isBusy}>
                  <RotateCcw size={14} aria-hidden /> {t("flow.discard")}
                </button>
                <button type="button" className="cta-button medium-button" onClick={() => void save()} disabled={isBusy}>
                  <Save size={14} aria-hidden /> {isSaving ? t("flow.saving") : t("flow.save")}
                </button>
              </>
            )}
            <button type="button" className="secondary-button medium-button" onClick={() => setDialog("delete")} aria-label={t("flows.delete")} title={t("flows.delete")}>
              <Trash2 size={14} aria-hidden />
            </button>
          </>
        }
        canvas={canvas}
        connections={connections}
      />
      {dialog === "delete" && <DeleteFlowDialog projectId={projectId} flow={flow} onClose={close} onDeleted={() => router.toProjectFlows(ref)} />}
      {dialog === "discard" && (
        <ConfirmDialog
          title={t("flow.discardTitle")}
          message={t("flow.discardMessage")}
          confirmLabel={t("flow.discard")}
          isBusy={isDiscarding}
          onCancel={close}
          onConfirm={async () => {
            await discard();
            close();
          }}
        />
      )}
    </>
  );
}
