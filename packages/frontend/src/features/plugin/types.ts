import type {
  ModelDeclarationSpec,
  TypeMapping,
  TypeMappings as DeclarationTypeMappings,
} from "@genara-io/plugin-sdk/declaration";
import type { PluginElementType } from "@genara-io/model";
import type { PluginOptionValue, RuleSeverity, UpdatePluginRequest } from "@core/schemas/plugin";

export type {
  RuleSeverity,
  PluginOptionValue,
  PluginConfigPatch,
  UpdatePluginRequest,
} from "@core/schemas/plugin";

export type PluginConfig = {
  options: Record<string, PluginOptionValue>;
  rules: Record<string, RuleSeverity>;
};

type PluginOptionBase = {
  key: string;
  label: string;
  description?: string;
  // Shown once a person changes the saved value.
  changeWarning?: string;
};

export type BooleanPluginOption = PluginOptionBase & {
  kind: "boolean";
  default: boolean;
  // What a new installation stores instead of the default.
  initial?: boolean;
};

export type NumberPluginOption = PluginOptionBase & {
  kind: "number";
  default: number;
  min: number;
  max: number;
};

export type EnumPluginOption = PluginOptionBase & {
  kind: "enum";
  default: string;
  values: { value: string; label: string; description?: string }[];
};

export type PathsPluginOption = PluginOptionBase & {
  kind: "paths";
  default: string[];
  placeholder?: string;
  maxEntries: number;
};

type TextLimits = {
  // The whole value has to match; the length is checked first.
  pattern: string;
  maxLength: number;
  placeholder?: string;
};

export type TextPluginOption = PluginOptionBase &
  TextLimits & {
    kind: "text";
    default: string;
  };

export type TextsPluginOption = PluginOptionBase &
  TextLimits & {
    kind: "texts";
    default: string[];
    maxEntries: number;
  };

export type PluginOption =
  | BooleanPluginOption
  | NumberPluginOption
  | EnumPluginOption
  | PathsPluginOption
  | TextPluginOption
  | TextsPluginOption;

export type PluginRule = {
  id: string;
  label: string;
  description: string;
  default: RuleSeverity;
  docsUrl?: string;
};

// No preview field: it renders from `modelDeclaration`; a pre-0.1.17 manifest's own preview is ignored.
export type DeclarationStyleContribution = {
  id: string;
  label: string;
  description: string;
  badge: string;
  imports?: string[];
};

// The shapes below are the SDK's, not copies: the same types the generator renders from.
export type ContributedTypeMapping = TypeMapping;

// `semantics` stays a plain string, the way the catalog serves it — nothing in the preview reads it.
export type DataTypeContribution = {
  id: string;
  label: string;
  description?: string;
  semantics: string;
  source?: string;
  mappings: Record<string, ContributedTypeMapping>;
};

export type TypeMappings = DeclarationTypeMappings;

export type ModelDeclarationContribution = ModelDeclarationSpec;

// How a plugin runs a project's job; `default` also covers every job no installation picked.
export type JobRuntimeContribution = {
  id: string;
  name: string;
  mark: string;
  description: string;
  default?: boolean;
};

// What a plugin for an external tool says about the tool; the endpoints are the keys a connection to the tool may name.
export type ExternalToolContribution = {
  name: string;
  description: string;
  endpoints?: { key: string; name: string; description?: string }[];
};

// What a persistence plugin stores and in which engine; mirrors plugin-sdk's persistence contribution.
export type PersistenceContribution = {
  id: string;
  scope: "relational" | "collection" | "keyvalue" | "vector";
  name: string;
  mark: string;
  description: string;
  tags?: string[];
  listTypes?: { id: string; name: string; elementTypes: string[] }[];
};

// The broker a plugin brings; an event runs on one.
export type MessagingContribution = { name: string };

// The files of a service that name the package of the plugin, such as package.json.
export type DetectContribution = { files: string[] };

// Only the parts the UI reads; the full profiles are plugin-sdk's ServiceRuntime / LanguageRuntime.
export type ServiceRuntimeContribution = {
  language: string;
  detect?: DetectContribution;
  toolchain?: { name: string; image?: string };
};

export type PluginContributes = {
  runtime?: ServiceRuntimeContribution;
  detect?: DetectContribution;
  persistence?: PersistenceContribution[];
  jobRuntimes?: JobRuntimeContribution[];
  externalTool?: ExternalToolContribution;
  messaging?: MessagingContribution;
  databaseLayout?: { kinds: string[] };
  options?: PluginOption[];
  rules?: PluginRule[];
  declarationStyles?: DeclarationStyleContribution[];
  dataTypes?: DataTypeContribution[];
  typeMappings?: TypeMappings;
  modelDeclaration?: ModelDeclarationContribution;
  // The access actor types whose entries the plugin enforces at runtime (plugin-sdk 0.5.2).
  enforcesAccess?: ("SERVICE" | "NAMED_ACTOR" | "ROLE" | "AUTHENTICATED")[];
};

// Mirrors plugin-sdk's PLUGIN_CATEGORIES.
export const PLUGIN_CATEGORIES = [
  "foundation",
  "framework",
  "persistence",
  "validation",
  "code-quality",
  "api",
  "security",
  "deployment",
  "networking",
  "observability",
  "secrets",
  "infrastructure",
  "messaging",
] as const;

export type PluginCategory = (typeof PLUGIN_CATEGORIES)[number];

// Optional beyond v2: pre-v2 catalog rows (ids like "eslint") lack `contributes`; read via presentation.ts.
/**
 * A plugin's own pictures, set by the catalog: the registry serves them as PNG files, iconDarkUrl for the dark theme.
 * Without them a plugin shows its built-in mark.
 */
export type PluginIconUrls = { iconUrl?: string | null; iconDarkUrl?: string | null };

export type PluginManifest = PluginIconUrls & {
  manifestVersion?: 2;
  // The namespace path (genara/zod): what a project's installation row names. getPlugins() sets it from the catalog's `path`.
  id: string;
  // plugin-service's pin <namespaceId>/<name>, the key of its artifact routes; set by the catalog.
  artifactId?: string;
  version: string;
  // Set by the catalog, not the manifest: the newest version's deprecation, if any.
  deprecationNote?: string | null;
  // Set by the catalog: published by Genara itself.
  verified?: boolean;
  displayName?: string;
  description: string;
  vendor: string;
  category?: PluginCategory;
  docsUrl?: string;
  engines?: { genara?: string; spec?: string };
  main?: string;
  ownedPaths?: string[];
  dependencies?: Record<string, string>;
  extends?: Record<string, string>;
  compatibleWith?: Record<string, string>;
  conflictsWith?: string[];
  target?: "project" | "service";
  // The types of elements it can be put on; absent means it works on the project as a whole.
  appliesTo?: PluginElementType[];
  contributes?: PluginContributes;
};

export type ContributedDeclarationStyle = DeclarationStyleContribution & {
  pluginId: string;
  pluginName: string;
};

// Tells "no plugin contributes this" from "we could not ask": both leave the lists empty.
export type PluginCatalogStatus = "ready" | "loading" | "unavailable";

export type ContributedDataType = DataTypeContribution & {
  pluginId: string;
  pluginName: string;
};

/** One element a plugin works on. A field carries the type the plugin gives it, every other element options and rules. */
export type PluginElement = NonNullable<UpdatePluginRequest["appliesTo"]>[number];

export type PluginInstallation = {
  pluginId: string;
  // The namespace's current address plus the name, when the backend could resolve it.
  pluginPath?: string;
  enabled: boolean;
  config: PluginConfig;
  // Exactly the elements it works on, each with settings of its own on top of `config`.
  appliesTo: PluginElement[];
  updatedAt: string | null;
  version: string;
  // Hard dependencies the same toggle enabled along with the plugin.
  alsoEnabled?: string[];
};

export type PluginVersion = {
  version: string;
  publishedAt: string;
  yanked: boolean;
  // Non-null while the version is deprecated; the vendor's hint what to use instead.
  deprecationNote?: string | null;
};

// Absent keys stay as they are; a null note lifts the deprecation.
export type VersionStatusChange = { yanked?: boolean; deprecationNote?: string | null };

export type Plugin = {
  manifest: PluginManifest;
  installation: PluginInstallation;
};

export type PluginDraft = {
  options: Record<string, PluginOptionValue>;
  rules: Record<string, RuleSeverity>;
  // Null until the user changes the choice: the lists of the project may still be loading.
  elements: PluginElement[] | null;
  // Only the keys a service sets differently from `options`.
  serviceOptions: Record<string, Record<string, PluginOptionValue>>;
};
