"use client";

import type { ReactNode } from "react";
import { ArrowLeft, GitBranch } from "lucide-react";
import Link from "next/link";
import { ErrorState, LoadingScreen } from "@/components/ui";
import { EditProvider } from "@/features/element";
import { useFlowPalette } from "@/features/graph/hooks";
import type { ConnectionGraph } from "@/features/graph/useConnectionGraph";
import { errorText, useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { fieldLimits } from "@/utils/validation";
import { createFlowSchema } from "@core/schemas/flow";
import type { CanvasDoc } from "../../hooks";
import { graphServices } from "../../summary";
import FlowCanvas from "../FlowCanvas/FlowCanvas";
import InlineText from "./InlineText";
import styles from "./FlowEditor.module.scss";

const LIMITS = fieldLimits(createFlowSchema.shape);

type Props = {
  projectId: string;
  projectRef: ProjectRef;
  /** Absent while it is a draft. */
  flowId?: string;
  name: string;
  nameError?: string;
  description: string;
  /** A draft takes every letter; a saved flow is changed when the field is left. */
  live?: boolean;
  /** False when it was refused. */
  onName: (name: string) => void | Promise<boolean>;
  onDescription: (description: string) => void | Promise<boolean>;
  /** Before the buttons: what state it is in. */
  badge?: ReactNode;
  actions: ReactNode;
  canvas: CanvasDoc;
  connections: { data?: ConnectionGraph; isError: boolean };
};

export function BackToFlows({ projectRef }: { projectRef: ProjectRef }) {
  const t = useT("pages");
  return (
    <Link className={styles.back} href={ROUTES.projectFlows(projectRef)}>
      <ArrowLeft size={16} aria-hidden />
      {t("flow.all")}
    </Link>
  );
}

/** One flow on its page, saved or not: its name and description, changed where they stand, and its canvas. */
export default function FlowEditor({ projectId, projectRef, flowId, name, nameError, description, live, onName, onDescription, badge, actions, canvas, connections }: Props) {
  const t = useT("pages");
  const tFlow = useT("flow");
  const palette = useFlowPalette(projectId);
  const services = palette.data ? graphServices(canvas.graph, palette.data) : [];
  return (
    <div className={styles.page}>
      <BackToFlows projectRef={projectRef} />
      <header className={styles.header}>
        <div className={styles.texts}>
          <InlineText heading live={live} value={name} errorText={nameError} label={tFlow("name")} placeholder={tFlow("namePlaceholder")} maxLength={LIMITS.name ?? 100} onCommit={onName} />
          <InlineText live={live} value={description} label={tFlow("description")} placeholder={tFlow("descriptionPlaceholder")} maxLength={LIMITS.description ?? 1000} onCommit={onDescription} />
          {services.length > 0 && (
            <ul className={styles.services} aria-label={t("flow.servicesInvolved")}>
              {services.map((service) => (
                <li key={service}>{service}</li>
              ))}
            </ul>
          )}
        </div>
        <div className={styles.actions}>
          {badge}
          {actions}
        </div>
      </header>

      {connections.isError ? (
        <ErrorState icon={<GitBranch size={22} />} title={name} description={errorText("ERR_CLIENT_FLOW_LOAD_FAILED")} tone="danger" />
      ) : canvas.isPending || !connections.data ? (
        <LoadingScreen />
      ) : (
        <EditProvider projectId={projectId}>
          <FlowCanvas
            projectId={projectId}
            graph={canvas.graph}
            flowId={flowId}
            projectRef={projectRef}
            connections={connections.data}
            onMove={canvas.move}
            onArrange={canvas.arrange}
            onInsert={canvas.insert}
            onConnect={canvas.connect}
            onRemove={canvas.remove}
            onMerge={canvas.merge}
            onSplit={canvas.split}
            history={{ canUndo: canvas.canUndo, canRedo: canvas.canRedo, onUndo: canvas.undo, onRedo: canvas.redo }}
          />
          <p className={styles.hint}>{t("flow.hint")}</p>
        </EditProvider>
      )}
    </div>
  );
}
