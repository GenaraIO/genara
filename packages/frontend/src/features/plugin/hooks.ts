"use client";

import { useMemo } from "react";
import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { qk } from "@/api/queryKeys";
import {
  getPluginCatalog,
  getPluginMaintainer,
  getPluginPreview,
  getPluginVersionManifest,
  getPluginVersions,
  getPlugins,
  removePlugin,
  updatePlugin,
  updateVersionStatus,
} from "./api";
import {
  collectDataTypes,
  collectDeclarationStyles,
  collectInstalledContributors,
  declarationContributors,
} from "./contributions";
import { buildPinKey, listOutdatedPins } from "./pins";
import { planElementUpdates, type ElementRef } from "./elements";
import type { DeclarationContributor } from "@genara-io/plugin-sdk/declaration";
import type {
  ContributedDataType,
  ContributedDeclarationStyle,
  Plugin,
  PluginCatalogStatus,
  PluginManifest,
  UpdatePluginRequest,
  VersionStatusChange,
} from "./types";

// For the import dialog: manifests without a project, so a detected plugin shows its real name.
export function usePluginCatalog(enabled = true) {
  return useQuery({
    queryKey: qk.pluginCatalog,
    queryFn: getPluginCatalog,
    enabled,
    staleTime: 5 * 60 * 1000,
  });
}

export function usePlugins(projectId: string) {
  return useQuery({
    queryKey: qk.plugins(projectId),
    queryFn: () => getPlugins(projectId),
    enabled: Boolean(projectId),
  });
}

// An empty list means "nothing contributes this" only when status is "ready".
export function usePluginDeclarationStyles(projectId: string): {
  styles: ContributedDeclarationStyle[];
  status: PluginCatalogStatus;
} {
  const {
    data = [],
    isPending,
    isError,
  } = useQuery({
    queryKey: qk.plugins(projectId),
    queryFn: () => getPlugins(projectId),
    enabled: Boolean(projectId),
    select: collectDeclarationStyles,
  });

  return { styles: data, status: catalogStatus(isPending, isError) };
}

// `isPending`, not `isLoading`: a disabled query stays pending, so "never asked" is not "ready".
const catalogStatus = (isPending: boolean, isError: boolean): PluginCatalogStatus => {
  if (isError) return "unavailable";
  return isPending ? "loading" : "ready";
};

export function usePluginDataTypes(projectId: string): ContributedDataType[] {
  const { data = [] } = useQuery({
    queryKey: qk.plugins(projectId),
    queryFn: () => getPlugins(projectId),
    enabled: Boolean(projectId),
    select: collectDataTypes,
  });

  return data;
}

export function usePluginDeclarationContributors(projectId: string): DeclarationContributor[] {
  const { data = [] } = useQuery({
    queryKey: qk.plugins(projectId),
    queryFn: () => getPlugins(projectId),
    enabled: Boolean(projectId),
    select: declarationContributors,
  });

  return data;
}

/** `installed` renders what the export writes; `latest` is what the catalog's versions would. */
export function useInstalledDeclarationContributors(projectId: string): {
  installed: DeclarationContributor[];
  latest: DeclarationContributor[];
  plugins: Plugin[];
} {
  const { data: plugins } = usePlugins(projectId);
  const pinned = usePinnedManifests(plugins);
  // `pinned` is a new map on every render; a published version never changes, so its keys stand for it.
  const pinnedKey = pinned ? [...pinned.keys()].join(",") : "";

  return useMemo(() => {
    const list = plugins ?? [];
    return {
      installed: collectInstalledContributors(list, pinned),
      latest: declarationContributors(list),
      plugins: list,
    };
  }, [plugins, pinnedKey]);
}

export function usePluginMutations(projectId: string) {
  const queryClient = useQueryClient();

  const update = useMutation({
    mutationFn: (vars: { pluginId: string; data: UpdatePluginRequest }) =>
      updatePlugin(projectId, vars.pluginId, vars.data),

    onMutate: async (vars) => {
      await queryClient.cancelQueries({ queryKey: qk.plugins(projectId) });
      const previous = queryClient.getQueryData<Plugin[]>(qk.plugins(projectId));

      queryClient.setQueryData<Plugin[]>(qk.plugins(projectId), (current) =>
        current?.map((plugin) =>
          plugin.manifest.id === vars.pluginId
            ? {
                ...plugin,
                installation: {
                  ...plugin.installation,
                  enabled: vars.data.enabled ?? plugin.installation.enabled,
                  appliesTo: vars.data.appliesTo ?? plugin.installation.appliesTo,
                  config: {
                    options: {
                      ...plugin.installation.config.options,
                      ...(vars.data.config?.options ?? {}),
                    },
                    rules: {
                      ...plugin.installation.config.rules,
                      ...(vars.data.config?.rules ?? {}),
                    },
                  },
                },
              }
            : plugin,
        ),
      );

      return { previous };
    },

    onError: (_error, _vars, context) => {
      if (context?.previous) {
        queryClient.setQueryData(qk.plugins(projectId), context.previous);
      }
    },

    onSettled: () => queryClient.invalidateQueries({ queryKey: qk.plugins(projectId) }),
  });

  const remove = useMutation({
    mutationFn: (vars: { pluginId: string; keep: string[] }) =>
      removePlugin(projectId, vars.pluginId, vars.keep),
    onSettled: () => queryClient.invalidateQueries({ queryKey: qk.plugins(projectId) }),
  });

  return { update, remove };
}

/**
 * Leaves exactly the selected plugins on an element. It reads the list anew: a plugin that has all elements of a type took a new one
 * the moment it was created.
 */
export function useElementPlugins(projectId: string) {
  const queryClient = useQueryClient();
  const { update } = usePluginMutations(projectId);

  const save = async (element: ElementRef, selected: readonly string[]) => {
    const plugins = await queryClient.fetchQuery({ queryKey: qk.plugins(projectId), queryFn: () => getPlugins(projectId), staleTime: 0 });
    for (const change of planElementUpdates(plugins, element, selected)) await update.mutateAsync(change);
  };

  return { save, isPending: update.isPending };
}

/**
 * The manifests of the versions enabled installations pin where the catalog shows a newer one, keyed by buildPinKey.
 * Undefined until every one has loaded, and after any failed: unknown must not read as "contributes nothing".
 */
export function usePinnedManifests(plugins: readonly Plugin[] | undefined): ReadonlyMap<string, PluginManifest> | undefined {
  const pins = plugins === undefined ? [] : listOutdatedPins(plugins);
  return useQueries({
    queries: pins.map((pin) => ({
      queryKey: qk.pluginVersionManifest(pin.pluginId, pin.version),
      queryFn: () => getPluginVersionManifest(pin.pluginId, pin.version),
      // A published version never changes its manifest.
      staleTime: Infinity,
    })),
    combine: (results) => {
      if (plugins === undefined || results.some((result) => result.data === undefined)) return undefined;
      return new Map(pins.map((pin, index) => [buildPinKey(pin), results[index]!.data!]));
    },
  });
}

export function usePluginVersions(pluginId: string) {
  return useQuery({
    queryKey: qk.pluginVersions(pluginId),
    queryFn: () => getPluginVersions(pluginId),
    enabled: Boolean(pluginId),
  });
}

// The yank and deprecate buttons only show for the owner (or the catalog account for genara/*).
export function usePluginMaintainer(pluginId: string) {
  return useQuery({
    queryKey: qk.pluginMaintainer(pluginId),
    queryFn: () => getPluginMaintainer(pluginId),
    enabled: Boolean(pluginId),
  });
}

// The whole "plugins" key: the version list, the catalog's deprecation and every project's view change together.
export function useVersionStatus(pluginId: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ version, change }: { version: string; change: VersionStatusChange }) =>
      updateVersionStatus(pluginId, version, change),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["plugins"] }),
  });
}

// Only while the drawer is open: a preview runs the plugin's program in code-generator-service.
export function usePluginPreview(pluginId: string, enabled: boolean) {
  return useQuery({
    queryKey: qk.pluginPreview(pluginId),
    queryFn: () => getPluginPreview(pluginId),
    enabled: enabled && Boolean(pluginId),
    staleTime: 5 * 60 * 1000,
    retry: false,
  });
}
