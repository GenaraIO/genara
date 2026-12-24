"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { findScope } from "../graph/model";
import { useConnectionGraph } from "../useConnectionGraph";
import styles from "./ConnectionCanvas/ConnectionCanvas.module.scss";
import GraphState from "./ConnectionsFrame/GraphState";
import ServiceDetail from "./ServiceDetail/ServiceDetail";
import WorkloadGraph from "./WorkloadGraph/WorkloadGraph";

type Props = { projectId: string; projectRef: ProjectRef; nodeId?: string };

/** The connections graph at one step: the whole project, a workload by its services, or a service or tool by its elements. */
export default function ConnectionNode({ projectId, projectRef, nodeId }: Props) {
  const t = useT("connection");
  const { data, isError } = useConnectionGraph(projectId);
  const open = useMemo(() => (data && nodeId !== undefined ? findScope(data.graph, nodeId) : undefined), [data, nodeId]);
  if (!data) return <GraphState isError={isError} />;
  if (nodeId === undefined) return <WorkloadGraph data={data} projectRef={projectRef} />;
  if (!open)
    return (
      <div className={`${styles.frame} ${styles.gone}`}>
        {t("detail.gone")}
        <Link href={ROUTES.projectConnections(projectRef)}>{t("detail.back")}</Link>
      </div>
    );
  return open.kind === "workload" ? <WorkloadGraph data={data} projectRef={projectRef} open={open} /> : <ServiceDetail data={data} projectRef={projectRef} open={open} />;
}
