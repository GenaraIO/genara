import type {
  PluginElementType,
  ProjectSpecification,
  ProjectSpecificationAPI,
} from '@genara-io/model';
import type { PluginManifestV2 } from './manifest.js';
import type { PluginConfig } from './config.js';

export { RULE_SEVERITIES } from './config.js';
export type { OptionValue, PluginConfig, RuleSeverity, ServiceGroup, DatabaseGroup } from './config.js';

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

/** One service of a workload, in the app that runs all of them. */
export type AppPart = { id: string; name: string; endpointIds: string[]; functionIds: string[] };

/** A workload that reaches the plugins as one service: what each of its services brought, and the endpoints only the app itself calls, which get no route. */
export type SharedApp = { parts: AppPart[]; innerEndpointIds: string[] };

export type PluginContext = {
  spec: ProjectSpecificationAPI;
  /** The raw validated specification, for fields the provider API does not surface. A workload of a framework that runs per service is one service in it. */
  specData: ProjectSpecification;
  /** Those services, by id. Absent without one. */
  sharedApps?: Record<string, SharedApp>;
  /** The spec as the project has it, for a plugin that writes about the model. Absent where `specData` is that one. */
  modelData?: ProjectSpecification;
  /** Set when the manifest declares `target: 'service'`. */
  serviceId?: string;
  /** This plugin's config: the project's, on a service run with the service's own settings on top. */
  config: PluginConfig;
  /** The same for one element it applies to: the project's config with the element's own settings on top. */
  configFor(type: PluginElementType, id: string): PluginConfig;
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
