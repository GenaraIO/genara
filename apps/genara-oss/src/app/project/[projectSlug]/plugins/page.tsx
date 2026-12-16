"use client";

import { use } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PLUGIN_VIEWS, PluginWorkspace, type PluginView } from "@/features/plugin";
import { useProjectAddress, useProjectId } from "@/features/project";
import { ROUTES } from "@/utils/routes";

interface PageProps {
  params: Promise<{ projectSlug: string }>;
}

const isView = (value: string | null): value is PluginView =>
  PLUGIN_VIEWS.some((view) => view === value);

export default function PluginsPage({ params }: PageProps) {
  const { projectSlug } = use(params);
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const requested = searchParams.get("view");
  const view: PluginView = isView(requested) ? requested : "installed";
  const category = searchParams.get("category") ?? "all";
  const framework = searchParams.get("framework") ?? undefined;

  return (
    <PluginWorkspace
      projectId={projectId}
      view={view}
      category={category}
      framework={framework}
      onNavigate={(nextView, nextCategory, nextFramework) => {
        const query = new URLSearchParams({ view: nextView });
        if (nextView === "browse" && nextCategory !== "all") query.set("category", nextCategory);
        if (nextView === "browse" && nextFramework) query.set("framework", nextFramework);
        router.replace(`${pathname}?${query.toString()}`, { scroll: false });
      }}
      pluginHref={(pluginId) => ROUTES.projectPlugin(ref, pluginId)}
    />
  );
}
