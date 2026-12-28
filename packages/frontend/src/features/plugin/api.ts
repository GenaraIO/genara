import axios from "axios";
import { applyDevDataSource, assertResolvedPath, pluginAxios, projectAxios } from "@/api/client";
import { getPublicEnv } from "@/config/runtimeEnv";
import { API_ENDPOINTS } from "@core/utils/constants";
import { updatePluginSchema } from "@core/schemas/plugin";
import { pathOf, pinOf, rememberPluginId } from "./pluginIds";
import type {
  Plugin,
  PluginConfig,
  PluginInstallation,
  PluginManifest,
  PluginVersion,
  UpdatePluginRequest,
  VersionStatusChange,
} from "./types";

const codeGeneratorAxios = axios.create({ withCredentials: true, allowAbsoluteUrls: false });
codeGeneratorAxios.interceptors.request.use((config) => {
  assertResolvedPath(config.url);
  config.baseURL = getPublicEnv().CODE_GENERATOR_URL;
  return applyDevDataSource(config, "CODE_GENERATOR_URL");
});

// Mirrors project-service's DEFAULT_PLUGIN_VERSION.
const DEFAULT_PLUGIN_VERSION = "1.0.0";

const notInstalled = (pluginId: string): PluginInstallation => ({
  pluginId,
  enabled: false,
  config: { options: {}, rules: {} },
  appliesTo: [],
  updatedAt: null,
  version: DEFAULT_PLUGIN_VERSION,
});

// A stored config is Partial and a seeded row carries `{}`; the accessors read both keys.
const withBothHalves = (installation: PluginInstallation): PluginInstallation => {
  const stored = installation.config as Partial<PluginConfig> | null;
  return {
    ...installation,
    config: { options: stored?.options ?? {}, rules: stored?.rules ?? {} },
    appliesTo: installation.appliesTo ?? [],
  };
};

// A catalog row names itself by its manifest id and carries `path` (the namespace path) and `artifactId` (the pin).
// The UI works on paths, so the id becomes the path, and so do the keys of dependencies and conflicts.
type CatalogRow = PluginManifest & { path?: string };

const readCatalog = (rows: CatalogRow[]): PluginManifest[] => {
  const pathOf = new Map<string, string>();
  for (const row of rows) {
    const path = row.path ?? row.id;
    pathOf.set(row.id, path);
    pathOf.set(path, path);
  }
  const rekey = (record: Record<string, string> | undefined) =>
    record === undefined
      ? undefined
      : Object.fromEntries(
          Object.entries(record).map(([key, range]) => [pathOf.get(key) ?? key, range]),
        );
  return rows.map(({ path, ...row }) => {
    const id = path ?? row.id;
    if (row.artifactId !== undefined) rememberPluginId(id, row.artifactId);
    return {
      ...row,
      id,
      ...(row.dependencies ? { dependencies: rekey(row.dependencies) } : {}),
      ...(row.conflictsWith
        ? { conflictsWith: row.conflictsWith.map((key) => pathOf.get(key) ?? key) }
        : {}),
    };
  });
};

// The catalog wins: an installation without a manifest is dropped.
export const getPlugins = async (projectId: string): Promise<Plugin[]> => {
  const [{ data: rows }, { data: installations }] = await Promise.all([
    pluginAxios.get<CatalogRow[]>("/catalog"),
    projectAxios.get<PluginInstallation[]>(API_ENDPOINTS.PLUGINS.OVERVIEW(projectId)),
  ]);
  const catalog = readCatalog(rows);
  // The installation brings its own current path, so a pin the catalog does not list still reads as a path.
  for (const installation of installations) {
    if (installation.pluginPath !== undefined)
      rememberPluginId(installation.pluginPath, installation.pluginId);
  }
  // The backend names an installed plugin by its pin; the catalog was read just above, so the pin has its path.
  const stored = installations.map((installation) => ({
    ...installation,
    pluginId: pathOf(installation.pluginId),
  }));

  return catalog.map((manifest) => {
    const own = stored.find((installation) => installation.pluginId === manifest.id);
    return { manifest, installation: own ? withBothHalves(own) : notInstalled(manifest.id) };
  });
};

export const getPluginCatalog = async (): Promise<PluginManifest[]> => {
  const { data } = await pluginAxios.get<CatalogRow[]>("/catalog");
  return readCatalog(data);
};

export const getPluginVersions = async (pluginId: string): Promise<PluginVersion[]> => {
  const { data } = await pluginAxios.get<PluginVersion[]>(artifactPath(pluginId));
  return data;
};

// The pin is <namespaceId>/<name>: two segments, each encoded on its own.
const artifactPath = (pluginId: string) =>
  `/artifacts/${pinOf(pluginId).split("/").map(encodeURIComponent).join("/")}`;

const versionPath = (pluginId: string, version: string) =>
  `${artifactPath(pluginId)}/${encodeURIComponent(version)}`;

// The route the export reads its pins from, so both agree on what a version contributes; the bundle comes along.
export const getPluginVersionManifest = async (
  pluginId: string,
  version: string,
): Promise<PluginManifest> => {
  const { data } = await pluginAxios.get<{ manifest: PluginManifest }>(
    versionPath(pluginId, version),
  );
  return data.manifest;
};

export const getPluginMaintainer = async (pluginId: string): Promise<boolean> => {
  const { data } = await pluginAxios.get<{ canMaintain: boolean }>(
    `${artifactPath(pluginId)}/maintainer`,
  );
  return data.canMaintain;
};

export const updateVersionStatus = async (
  pluginId: string,
  version: string,
  change: VersionStatusChange,
): Promise<PluginVersion> => {
  const { data } = await pluginAxios.patch<PluginVersion>(versionPath(pluginId, version), change);
  return data;
};

export const updatePlugin = async (
  projectId: string,
  pluginId: string,
  input: UpdatePluginRequest,
): Promise<PluginInstallation> => {
  const { data } = await projectAxios.patch<PluginInstallation>(
    API_ENDPOINTS.PLUGINS.ONE(projectId, pinOf(pluginId)),
    updatePluginSchema.parse(input),
  );
  return {
    ...data,
    pluginId: pathOf(data.pluginId),
    ...(data.alsoEnabled ? { alsoEnabled: data.alsoEnabled.map(pathOf) } : {}),
  };
};

// Plugins that build on it go with it, except the ones named in `keep`.
export const removePlugin = async (
  projectId: string,
  pluginId: string,
  keep: string[] = [],
): Promise<void> => {
  const params = new URLSearchParams(keep.map((id) => ["keep", pinOf(id)]));
  await projectAxios.delete(API_ENDPOINTS.PLUGINS.ONE(projectId, pinOf(pluginId)), { params });
};

// Rendered against the demonstration specification, not against a project.
export type PluginPreviewFile = {
  path: string;
  content: string;
  pluginId: string | null;
};

export type PluginPreview = {
  stack: { id: string; version: string; asked: boolean }[];
  files: PluginPreviewFile[];
  // Plugin ids only; why a plugin failed is in its own log.
  failed: string[];
  logs: Record<string, string[]>;
  /** Set when the run did not finish, e.g. "crashed (exit 1)"; stderr is the end of what it printed. */
  crashed?: string;
  stderr?: string;
};

// code-generator-service, like the export: project-service runs no plugin programs.
export async function getPluginPreview(pluginId: string): Promise<PluginPreview> {
  const { data } = await codeGeneratorAxios.get<PluginPreview>(
    API_ENDPOINTS.PLUGIN_PREVIEW(pinOf(pluginId)),
  );
  return data;
}
