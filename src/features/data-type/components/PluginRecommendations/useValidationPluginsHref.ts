"use client";

import { useMemo } from "react";
import { useParams } from "next/navigation";
import { usePlugins } from "@/features/plugin";
import { useProjectAddress } from "@/features/project";
import { useServices } from "@/features/service";
import { ROUTES } from "@/utils/routes";
import { listProjectFrameworks } from "../../pluginRecommendations";

const VALIDATION_CATEGORY = "validation";

/** The Plugins page, filtered to validation plugins that fit the project's main framework. */
export function useValidationPluginsHref(projectId: string): string | undefined {
  const params = useParams<{ projectSlug?: string }>();
  const projectSlug = params?.projectSlug ?? "";
  const { ref } = useProjectAddress(projectSlug);
  const { data: plugins } = usePlugins(projectId);
  const { data: services } = useServices(projectId);

  const framework = useMemo(
    () => (plugins ? listProjectFrameworks(plugins, services ?? [])[0]?.id : undefined),
    [plugins, services],
  );

  if (!projectSlug) return undefined;
  return ROUTES.projectPluginsBrowse(ref, { category: VALIDATION_CATEGORY, framework });
}
