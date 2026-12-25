"use client";

import { useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { ArrowLeft, GitBranch, LayoutGrid, Pencil, Plus, RotateCcw, Save, Trash2 } from "lucide-react";
import { refKey } from "@genara-io/model";
import type { ElementTypeName } from "@core/schemas/flow";
import { EndpointModal, useServiceEndpoints } from "@/features/endpoint";
import { EventModal, useEvents } from "@/features/event";
import { FunctionModal, useProjectFunctions } from "@/features/function";
import { useConnections } from "@/features/connection";
import { NewElementDialog } from "@/features/new-element";
import { useProjectAddress, useProjectId } from "@/features/project";
import {
  AddElementModal,
  graphServices,
  nextPosition,
  useFlowDoc,
  DeleteFlowDialog,
  useFlowPalette,
  useFlows,
  flowServices,
  FlowCanvas,
  FlowModal,
  type FlowNodeData,
} from "@/features/flow";
import { PageHeader } from "@/components/layout";
import { ConfirmDialog, ErrorState, LoadingScreen } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import { useAppRouter } from "@/utils/router";
import { ROUTES } from "@/utils/routes";
import { useNamedEntity } from "@/utils/useNamedEntity";
import styles from "./page.module.scss";

type Dialog = "edit" | "delete" | "add" | "discard" | "layout" | null;

export default function FlowDetailPage() {
  const { projectSlug, flowId } = useParams<{ projectSlug: string; flowId: string }>();
  const t = useT("pages");
  const router = useAppRouter();
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  const { data: flows, isPending, error } = useFlows(projectId);
  const palette = useFlowPalette(projectId);
  const { data: connections = [] } = useConnections(projectId);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [creating, setCreating] = useState<ElementTypeName | null>(null);
  const { data: functions = [] } = useProjectFunctions(projectId);
  const { data: events = [] } = useEvents(projectId);
  const [opened, setOpened] = useState<{ kind: "function" | "endpoint" | "event"; id: string } | null>(null);
  const endpointService =
    opened?.kind === "endpoint" ? (palette.data?.endpoints.find((entry) => entry.id === opened.id)?.serviceId ?? "") : "";
  const { data: serviceEndpoints = [] } = useServiceEndpoints(projectId, endpointService);
  const openedFunction = opened?.kind === "function" ? functions.find((each) => each.id === opened.id) : undefined;
  const openedEndpoint = opened?.kind === "endpoint" ? serviceEndpoints.find((each) => each.id === opened.id) : undefined;
  const openedEvent = opened?.kind === "event" ? events.find((each) => each.id === opened.id) : undefined;
  const closeOpened = () => setOpened(null);

  // The connections that exist, with their access: an edge whose connection is missing shows as new.
  const known = useMemo(() => new Map(connections.map((connection) => [connection.id, connection.access])), [connections]);

  // Functions, endpoints and events open their dialog here; databases and tools are pages of their own.
  const openNode = (node: FlowNodeData) => {
    if (node.kind === "function" || node.kind === "endpoint" || node.kind === "event") setOpened({ kind: node.kind, id: node.refId });
    else if (node.kind === "database") router.push(ROUTES.projectDatabase(ref, node.refId));
    else if (node.kind === "externalTool") router.push(ROUTES.projectTool(ref, node.refId));
  };

  const flow = useNamedEntity(flows, flowId, (name) => ROUTES.projectFlow(ref, name)) ?? null;
  const doc = useFlowDoc(projectId, flow?.id);
  const present = useMemo(() => new Set(doc.graph.nodes.map((node) => refKey(node.ref))), [doc.graph]);
  const close = () => setDialog(null);

  const backButton = (
    <button className={styles.backButton} onClick={() => router.toProjectFlows(ref)}>
      <ArrowLeft size={16} />
      {t("flow.all")}
    </button>
  );

  if (isPending) return <LoadingScreen />;

  if (error || !flow) {
    return (
      <div className={styles.container}>
        {backButton}
        <ErrorState
          icon={<GitBranch size={22} />}
          title={t("flow.title")}
          description={errorText(error ? "ERR_CLIENT_FLOW_LOAD_FAILED" : "ERR_FLOW_NOT_FOUND")}
          tone="danger"
        />
      </div>
    );
  }

  const services = palette.data && !doc.isPending ? graphServices(doc.graph, palette.data) : flowServices(flow);

  return (
    <div className={styles.container}>
      {backButton}
      <PageHeader
        title={flow.name}
        subtitle={flow.description || undefined}
        actions={
          <div className={styles.headerActions}>
            <span className={styles.status}>{doc.isSaving ? <span className={styles.saving}>{t("flow.saving")}</span> : null}</span>
            <button className="secondary-button small-button" onClick={() => setDialog("edit")} aria-label={t("flow.edit")}>
              <Pencil size={14} />
            </button>
            <button className="secondary-button small-button" onClick={() => setDialog("delete")} aria-label={t("flows.delete")}>
              <Trash2 size={14} />
            </button>
          </div>
        }
      />

      <div className={styles.toolbar}>
        <ul className={styles.services} aria-label={t("flow.servicesInvolved")}>
          {services.map((service) => (
            <li key={service} className={styles.serviceChip}>
              {service}
            </li>
          ))}
        </ul>
        <div className={styles.draftActions}>
          {doc.isUnsaved ? (
            <>
              <span className={styles.unsaved}>{t("flow.unsaved")}</span>
              <button className="secondary-button small-button" onClick={() => setDialog("discard")} disabled={doc.isSaving || doc.isDiscarding}>
                <RotateCcw size={14} /> {t("flow.discard")}
              </button>
              <button className="cta-button small-button" onClick={() => void doc.save()} disabled={doc.isSaving || doc.isDiscarding}>
                <Save size={14} /> {t("flow.save")}
              </button>
            </>
          ) : null}
          <button
            className="secondary-button small-button"
            onClick={() => (doc.isUnsaved ? setDialog("layout") : void doc.layout())}
            disabled={doc.isPending || doc.isLayingOut || doc.graph.nodes.length === 0}>
            <LayoutGrid size={14} /> {t("flow.layout")}
          </button>
          <button className="secondary-button small-button" onClick={() => setDialog("add")} disabled={!palette.data || doc.isPending}>
            <Plus size={14} /> {t("flow.addElement")}
          </button>
        </div>
      </div>

      {doc.isPending || palette.isPending ? (
        <LoadingScreen />
      ) : palette.error || !palette.data ? (
        <ErrorState icon={<GitBranch size={22} />} title={flow.name} description={errorText("ERR_CLIENT_FLOW_LOAD_FAILED")} tone="danger" />
      ) : (
        <>
          <FlowCanvas
            key={flow.id}
            graph={doc.graph}
            palette={palette.data}
            known={known}
            onMove={doc.move}
            onConnect={doc.connect}
            onRemove={doc.remove}
            onMerge={doc.merge}
            onSplit={doc.split}
            onOpenNode={openNode}
            history={{ canUndo: doc.canUndo, canRedo: doc.canRedo, onUndo: doc.undo, onRedo: doc.redo }}
          />
          <p className={styles.hint}>{t("flow.hint")}</p>
        </>
      )}

      {openedFunction ? <FunctionModal projectId={projectId} fn={openedFunction} onClose={closeOpened} /> : null}
      {openedEndpoint ? <EndpointModal projectId={projectId} endpoint={openedEndpoint} onClose={closeOpened} /> : null}
      {openedEvent ? <EventModal projectId={projectId} event={openedEvent} onClose={closeOpened} /> : null}
      {dialog === "edit" ? <FlowModal projectId={projectId} flow={flow} onClose={close} /> : null}
      {dialog === "delete" ? (
        <DeleteFlowDialog projectId={projectId} flow={flow} onClose={close} onDeleted={() => router.toProjectFlows(ref)} />
      ) : null}
      {dialog === "discard" ? (
        <ConfirmDialog
          title={t("flow.discardTitle")}
          message={t("flow.discardMessage")}
          confirmLabel={t("flow.discard")}
          isBusy={doc.isDiscarding}
          onCancel={close}
          onConfirm={async () => {
            await doc.discard();
            close();
          }}
        />
      ) : null}
      {dialog === "layout" ? (
        <ConfirmDialog
          title={t("flow.layoutTitle")}
          message={t("flow.layoutMessage")}
          confirmLabel={t("flow.layout")}
          isBusy={doc.isLayingOut}
          onCancel={close}
          onConfirm={async () => {
            await doc.layout();
            close();
          }}
        />
      ) : null}
      {dialog === "add" && palette.data ? (
        <AddElementModal
          draftKey={`flow-element:${projectId}:${flow.id}`}
          palette={palette.data}
          position={nextPosition(doc.graph)}
          present={present}
          onAdd={doc.add}
          onCreate={(kind) => {
            close();
            setCreating(kind);
          }}
          onClose={close}
        />
      ) : null}
      {creating ? (
        <NewElementDialog
          projectId={projectId}
          type={creating}
          onCreated={({ type, id }) => doc.add({ type, id }, nextPosition(doc.graph))}
          onClose={() => setCreating(null)}
        />
      ) : null}
    </div>
  );
}
