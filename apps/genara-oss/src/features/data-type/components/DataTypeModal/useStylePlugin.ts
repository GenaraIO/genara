"use client";

import { useMemo } from "react";
import { useParams } from "next/navigation";
import { hasUpdate, type Plugin } from "@/features/plugin";
import { useProjectAddress } from "@/features/project";
import { ROUTES } from "@/utils/routes";
import type { StyleUpdate } from "./dataTypePreview";

/** The plugin behind a plugin style: its name, its page, and the newer version the catalog offers. */
export type StylePlugin = { name: string; href?: string; update?: StyleUpdate };

export function useStylePlugin(plugins: Plugin[], pluginId: string | undefined): StylePlugin | undefined {
  const params = useParams<{ projectSlug?: string }>();
  const projectSlug = params?.projectSlug ?? "";
  const { ref } = useProjectAddress(projectSlug);

  const hasAddress = Boolean(projectSlug);

  // Memoized: the dialog recounts its rule notes whenever this changes.
  return useMemo(() => {
    const plugin = pluginId ? plugins.find((entry) => entry.manifest.id === pluginId) : undefined;
    if (!plugin) return undefined;
    return {
      name: plugin.manifest.displayName ?? plugin.manifest.id,
      href: hasAddress ? ROUTES.projectPlugin(ref, plugin.manifest.id) : undefined,
      update: hasUpdate(plugin)
        ? { installed: plugin.installation.version, latest: plugin.manifest.version }
        : undefined,
    };
  }, [plugins, pluginId, hasAddress, ref]);
}
