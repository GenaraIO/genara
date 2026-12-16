"use client";

import { useState } from "react";
import { useParams } from "next/navigation";
import { ArrowLeft, GitBranch, Pencil, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { EndpointModal, useServiceEndpoints } from "@/features/endpoint";
import { EventModal, useEvents } from "@/features/event";
import { ProcessModal, useProjectProcesses } from "@/features/process";
import { useProjectAddress, useProjectId } from "@/features/project";
import {
  AddElementModal,
  graphServices,
  nextPosition,
  useWorkflowDoc,
  DeleteWorkflowDialog,
  useWorkflowPalette,
  useWorkflows,
  workflowServices,
  WorkflowCanvas,
  WorkflowModal,
} from "@/features/workflow";
import { PageHeader } from "@/components/layout";
import { ConfirmDialog, ErrorState, LoadingScreen } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import { useAppRouter } from "@/utils/router";
import { ROUTES } from "@/utils/routes";
import { useNamedEntity } from "@/utils/useNamedEntity";
import styles from "./page.module.scss";

type Dialog = "edit" | "delete" | "add" | "discard" | null;

export default function WorkflowDetailPage() {
  const { projectSlug, workflowId } = useParams<{
    projectSlug: string;
    workflowId: string;
  }>();
  const t = useT("pages");
  const router = useAppRouter();
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  const { data: workflows, isPending, error } = useWorkflows(projectId);
  const palette = useWorkflowPalette(projectId);
  const [dialog, setDialog] = useState<Dialog>(null);
  const { data: processes = [] } = useProjectProcesses(projectId);
  const { data: events = [] } = useEvents(projectId);
  const [opened, setOpened] = useState<{ kind: "process" | "endpoint" | "event"; id: string } | null>(null);
  const endpointService =
    opened?.kind === "endpoint"
      ? (palette.data?.endpoints.find((entry) => entry.id === opened.id)?.serviceId ?? "")
      : "";
  const { data: serviceEndpoints = [] } = useServiceEndpoints(projectId, endpointService);
  const openedProcess = opened?.kind === "process" ? processes.find((each) => each.id === opened.id) : undefined;
  const openedEndpoint = opened?.kind === "endpoint" ? serviceEndpoints.find((each) => each.id === opened.id) : undefined;
  const openedEvent = opened?.kind === "event" ? events.find((each) => each.id === opened.id) : undefined;
  const closeOpened = () => setOpened(null);

  // Processes, endpoints and events open their dialog here; databases are pages of their own.
  const openNode = (node: { kind: string; refId?: string }) => {
    if (!node.refId) return;
    if (node.kind === "process" || node.kind === "endpoint" || node.kind === "event") {
      setOpened({ kind: node.kind, id: node.refId });
    } else if (node.kind === "database") {
      router.push(ROUTES.projectDatabase(ref, node.refId));
    }
  };

  const workflow = useNamedEntity(workflows, workflowId, (name) => ROUTES.projectWorkflow(ref, name)) ?? null;
  const doc = useWorkflowDoc(projectId, workflow?.id);
  const close = () => setDialog(null);

  const backButton = (
    <button className={styles.backButton} onClick={() => router.toProjectWorkflows(ref)}>
      <ArrowLeft size={16} />
      {t("workflow.all")}
    </button>
  );

  if (isPending) return <LoadingScreen />;

  if (error || !workflow) {
    return (
      <div className={styles.container}>
        {backButton}
        <ErrorState
          icon={<GitBranch size={22} />}
          title={t("workflow.title")}
          description={errorText(
            error ? "ERR_CLIENT_WORKFLOW_LOAD_FAILED" : "ERR_WORKFLOW_NOT_FOUND",
          )}
          tone="danger"
        />
      </div>
    );
  }

  const services =
    palette.data && !doc.isPending
      ? graphServices(doc.graph, palette.data)
      : workflowServices(workflow);

  return (
    <div className={styles.container}>
      {backButton}
      <PageHeader
        title={workflow.name}
        subtitle={workflow.description || undefined}
        actions={
          <div className={styles.headerActions}>
            <span className={styles.status}>
              {doc.isSaving ? <span className={styles.saving}>{t("workflow.saving")}</span> : null}
            </span>
            <button
              className="secondary-button small-button"
              onClick={() => setDialog("edit")}
              aria-label={t("workflow.edit")}>
              <Pencil size={14} />
            </button>
            <button
              className="secondary-button small-button"
              onClick={() => setDialog("delete")}
              aria-label={t("workflows.delete")}>
              <Trash2 size={14} />
            </button>
          </div>
        }
      />

      <div className={styles.toolbar}>
        <ul className={styles.services} aria-label={t("workflow.servicesInvolved")}>
          {services.map((service) => (
            <li key={service} className={styles.serviceChip}>
              {service}
            </li>
          ))}
        </ul>
        <div className={styles.draftActions}>
          {doc.isUnsaved ? (
            <>
              <span className={styles.unsaved}>{t("workflow.unsaved")}</span>
              <button
                className="secondary-button small-button"
                onClick={() => setDialog("discard")}
                disabled={doc.isSaving || doc.isDiscarding}>
                <RotateCcw size={14} /> {t("workflow.discard")}
              </button>
              <button
                className="cta-button small-button"
                onClick={() => void doc.save()}
                disabled={doc.isSaving || doc.isDiscarding}>
                <Save size={14} /> {t("workflow.save")}
              </button>
            </>
          ) : null}
          <button
            className="secondary-button small-button"
            onClick={() => setDialog("add")}
            disabled={!palette.data || doc.isPending}>
            <Plus size={14} /> {t("workflow.addElement")}
          </button>
        </div>
      </div>

      {doc.isPending || palette.isPending ? (
        <LoadingScreen />
      ) : palette.error || !palette.data ? (
        <ErrorState
          icon={<GitBranch size={22} />}
          title={workflow.name}
          description={errorText("ERR_CLIENT_WORKFLOW_LOAD_FAILED")}
          tone="danger"
        />
      ) : (
        <>
          <WorkflowCanvas
            key={workflow.id}
            graph={doc.graph}
            palette={palette.data}
            onMove={doc.move}
            onConnect={doc.connect}
            onSetAccess={doc.setAccess}
            onRemove={doc.remove}
            onOpenNode={openNode}
            history={{ canUndo: doc.canUndo, canRedo: doc.canRedo, onUndo: doc.undo, onRedo: doc.redo }}
          />
          <p className={styles.hint}>{t("workflow.hint")}</p>
        </>
      )}

      {openedProcess ? <ProcessModal projectId={projectId} process={openedProcess} onClose={closeOpened} /> : null}
      {openedEndpoint ? (
        <EndpointModal projectId={projectId} endpoint={openedEndpoint} onClose={closeOpened} />
      ) : null}
      {openedEvent ? <EventModal projectId={projectId} event={openedEvent} onClose={closeOpened} /> : null}
      {dialog === "edit" ? (
        <WorkflowModal projectId={projectId} workflow={workflow} onClose={close} />
      ) : null}
      {dialog === "delete" ? (
        <DeleteWorkflowDialog
          projectId={projectId}
          workflow={workflow}
          onClose={close}
          onDeleted={() => router.toProjectWorkflows(ref)}
        />
      ) : null}
      {dialog === "discard" ? (
        <ConfirmDialog
          title={t("workflow.discardTitle")}
          message={t("workflow.discardMessage")}
          confirmLabel={t("workflow.discard")}
          isBusy={doc.isDiscarding}
          onCancel={close}
          onConfirm={async () => {
            await doc.discard();
            close();
          }}
        />
      ) : null}
      {dialog === "add" && palette.data ? (
        <AddElementModal
          draftKey={`workflow-element:${projectId}:${workflow.id}`}
          palette={palette.data}
          position={nextPosition(doc.graph)}
          onAdd={doc.add}
          onClose={close}
        />
      ) : null}
    </div>
  );
}
