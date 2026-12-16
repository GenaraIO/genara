"use client";

import { PluginCatalog, type PluginCategory } from "@/features/plugin";
import { useProjectId } from "@/features/project";
import { useT } from "@/i18n";

const INFRASTRUCTURE: readonly PluginCategory[] = ["infrastructure", "deployment", "networking", "secrets", "messaging"];

export default function InfrastructurePage() {
  const t = useT("pages");
  const projectId = useProjectId();
  return (
    <PluginCatalog
      projectId={projectId}
      title={t("infra.title")}
      categories={INFRASTRUCTURE}
      describe={(installed, total) => t("infra.describe", { installed, total })}
    />
  );
}
