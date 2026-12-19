"use client";

import { use } from "react";
import { PluginDetail } from "@/features/plugin";
import { useProject, useProjectAddress, useProjectId } from "@/features/project";
import { ROUTES } from "@/utils/routes";
import { useT } from "@/i18n";

interface PageProps {
  params: Promise<{ projectSlug: string; pluginId: string }>;
}

export default function PluginDetailPage({ params }: PageProps) {
  const { projectSlug, pluginId } = use(params);
  const t = useT("pages");
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  const { data: project } = useProject(projectId);

  return (
    <PluginDetail
      projectId={projectId}
      projectName={project?.name ?? t("plugin.thisProject")}
      pluginId={decodeURIComponent(pluginId)}
      browseHref={(category) => {
        const query = new URLSearchParams({ view: "browse" });
        if (category) query.set("category", category);
        return `${ROUTES.projectPlugins(ref)}?${query.toString()}`;
      }}
      pluginHref={(id) => ROUTES.projectPlugin(ref, id)}
    />
  );
}
