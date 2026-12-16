import type {
  ProjectSpecification,
  ProjectSpecificationAPI,
} from '@genara-io/sdk-spec';
import type { PluginManifestV2 } from './manifest.js';

export const RULE_SEVERITIES = ['off', 'warn', 'error'] as const;
export type RuleSeverity = (typeof RULE_SEVERITIES)[number];

/** A set of services that one app serves together; a service belongs to at most one group. */
export type ServiceGroup = { name: string; serviceIds: string[] };

/** A set of databases that live in one place, for example one SQLite file; a database belongs to at most one group. */
export type DatabaseGroup = { name: string; databaseIds: string[] };

export type OptionValue = boolean | number | string | string[] | ServiceGroup[] | DatabaseGroup[] | (ServiceGroup | DatabaseGroup)[];

export type PluginConfig = {
  options: Record<string, OptionValue>;
  rules: Record<string, RuleSeverity>;
};

export type JsonValue = string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

/**
 * The only file surface a plugin gets. Every path is resolved inside the staging tree; deletes go
 * through `delete` (a whiteout the host records) — a raw unlink would not survive the overlay.
 */
export type Workspace = {
  read(path: string): Promise<string | null>;
  write(path: string, content: string): Promise<void>;
  delete(path: string): Promise<void>;
  list(prefix?: string): Promise<string[]>;
  exists(path: string): Promise<boolean>;
  /** Key-level JSON merge; scalar values in the patch win over existing ones. */
  mergeJson(path: string, patch: JsonObject): Promise<void>;
  /** Absolute path of the plugin's writable tree, for libraries that need a real directory. */
  root: string;
};

export type PluginWriteReport = {
  created: string[];
  modified: string[];
  deleted: string[];
};

export type AppliedPluginInfo = {
  id: string;
  /** The registry pin <namespaceId>/<name>; list types of a column are named by it. Absent in tests and local runs. */
  artifactId?: string;
  version: string;
  manifest: PluginManifestV2;
  /** Present once the plugin has run; later plugins read it to find what earlier ones produced. */
  report?: PluginWriteReport;
};

export type AppliedPlugins = {
  has(id: string): boolean;
  get(id: string): AppliedPluginInfo | undefined;
  all(): AppliedPluginInfo[];
};

export type PluginContext = {
  spec: ProjectSpecificationAPI;
  /** The raw validated specification — for fields the provider API does not surface. */
  specData: ProjectSpecification;
  /** Set when the manifest declares `target: 'service'`. */
  serviceId?: string;
  /** This plugin's config for the current scope: the project's, with the service's override on a service run. */
  config: PluginConfig;
  /** The same, resolved for every service in the run — how a project-target plugin reads per-service settings. */
  serviceConfig: Record<string, PluginConfig>;
  workspace: Workspace;
  plugins: AppliedPlugins;
  log(level: 'info' | 'warn', message: string): void;
};

/** Create-only: a transition adds new files, it never reads, changes or deletes the project. */
export type AppendWorkspace = {
  write(path: string, content: string): Promise<void>;
};

export type TransitionContext = Omit<PluginContext, 'workspace'> & {
  /** The spec the project was last rendered from; null for a project that starts now. */
  before: ProjectSpecification | null;
  workspace: AppendWorkspace;
};
