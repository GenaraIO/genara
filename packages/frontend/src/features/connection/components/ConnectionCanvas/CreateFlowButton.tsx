"use client";

import { Route } from "lucide-react";
import { seedOfNode, useFlowDrafts } from "@/features/flow";
import type { Scope } from "@/features/graph/model";
import type { ConnectionGraph } from "@/features/graph/useConnectionGraph";
import { useT } from "@/i18n";
import type { ProjectRef } from "@/utils/routes";

type Props = { projectId: string; projectRef: ProjectRef; data: ConnectionGraph; open?: Scope };

/** Starts a flow about what is open: an element with its connections, or everything of a service, a workload or a tool. */
export default function CreateFlowButton({ projectId, projectRef, data: { graph, edges }, open }: Props) {
  const t = useT("connection");
  const { create } = useFlowDrafts(projectId, projectRef);
  const start = () => (open ? create(seedOfNode(graph, edges, open), open.kind === "element" ? undefined : open.name) : create());
  return (
    <button type="button" className="secondary-button small-button" title={open && t("map.flowHint", { name: open.name })} onClick={start}>
      <Route size={14} aria-hidden /> {t("map.emptyFlow")}
    </button>
  );
}
