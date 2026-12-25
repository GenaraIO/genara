"use client";

import { useMemo } from "react";
import Link from "next/link";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { findScope } from "@/features/graph/model";
import { useConnectionGraph } from "@/features/graph/useConnectionGraph";
import CardGraph from "./CardGraph/CardGraph";
import styles from "@/features/graph/components/canvas.module.scss";
import GraphState from "./ConnectionsFrame/GraphState";
import ServiceDetail from "./ServiceDetail/ServiceDetail";

type Props = { projectId: string; projectRef: ProjectRef; nodeId?: string };

/** The connections graph at one step: the whole project, a workload by its services, a service or tool by its elements, or one element. */
export default function ConnectionNode({ projectId, projectRef, nodeId }: Props) {
  const t = useT("connection");
  const { data, isError } = useConnectionGraph(projectId);
  const open = useMemo(() => (data && nodeId !== undefined ? findScope(data.graph, nodeId) : undefined), [data, nodeId]);
  if (!data) return <GraphState isError={isError} />;
  if (nodeId === undefined) return <CardGraph data={data} projectId={projectId} projectRef={projectRef} />;
  if (!open)
    return (
      <div className={`${styles.frame} ${styles.gone}`}>
        {t("detail.gone")}
        <Link href={ROUTES.projectConnections(projectRef)}>{t("detail.back")}</Link>
      </div>
    );
  const View = open.kind === "service" || open.kind === "tool" ? ServiceDetail : CardGraph;
  return <View data={data} projectId={projectId} projectRef={projectRef} open={open} />;
}
