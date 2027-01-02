export { GENARA_ENGINE_VERSION } from './engine-version.js';
export { definePlugin, type PluginModule } from './define-plugin.js';
export { PLUGIN_ICONS, type PluginIconName } from './plugin-icons.js';
export type {
  AppendWorkspace,
  AppPart,
  AppliedPluginInfo,
  AppliedPlugins,
  JsonObject,
  JsonValue,
  OptionValue,
  PluginConfig,
  PluginContext,
  PluginWriteReport,
  SharedApp,
  RuleSeverity,
  ServiceGroup,
  DatabaseGroup,
  TransitionContext,
  Workspace,
} from './context.js';
export {
  checkServiceGroups,
  checkDatabaseGroups,
  groupMembersOf,
  GROUP_SUBJECTS,
  type GroupSubject,
  checkTextValue,
  compileTextPattern,
  defineManifest,
  MAX_TEXT_LENGTH,
  parseManifestV2,
  pathEntrySchema,
  PLUGIN_CATEGORIES,
  pluginManifestV2Schema,
  pluginOptionSchema,
  pluginRuleSchema,
  pluginId,
  semverRange,
  semverString,
  type PluginCategory,
  type PluginManifestInput,
  type PluginManifestV2,
  type PluginOption,
  type PluginRule,
  type FrameworkRuntime,
  type LanguageRuntime,
  type RuntimeProfile,
  type DetectRule,
} from './manifest.js';
export { configSchemaFor, defaultConfig, mergeConfig } from './manifest-config.js';
export { findServiceRuntime, mergeRuntime, rendersService, type ServiceRuntime } from './service-runtime.js';
export {
  declarationStyleRef,
  DeclarationStyleError,
  resolveDeclarationStyle,
  type DeclarationStyleOwner,
  type DeclarationStyleRef,
} from './declaration-style.js';
export { bumpKind, compareVersions, isValidRange, parseVersion, satisfies, type BumpKind, type Version } from './semver.js';

// The declaration vocabulary and renderer, shared with the template and the frontend. Also
// published as `@genara-io/plugin-sdk/declaration` — that subpath pulls in neither
// the kernel's node: imports nor zod, which is what lets a browser import it.
export * from './declaration/index.js';

// Rendering and AST helpers — libraries a plugin may use, not the plugin boundary.
export * from './render/directives.js';
export * from './render/placeholders.js';
export * from './render/renderer.js';
export * from './render/vocabulary.js';
export { addToEdited } from './ast/additions.js';
export * from './ast/elements.js';
export * from './ast/imports.js';
export * from './ast/seams.js';

// The derived deployment graph lives here because plugins must not import each other to run.
// What the connections say, as the model derives it: plugins read access through these, not by walking the spec.
export { connectionIdOf, cronJobLayout, effectiveAccess, ownerServiceOf, workloadOf, type CallAccess, type EffectiveAccess, type ElementRef, type FunctionCallAccess } from '@genara-io/model';
export * from './graph.js';
export { appliesToUnit, buildAppGraph, buildAppUnits, buildDatabaseFiles, ciFileOf, inUnit, mergeDatabaseFiles, optionsFor, type AppGraph, type DatabaseFile, type AppUnit, type AppWorkload } from './apps.js';
export * from './databases.js';
export * from './element-rules.js';
export { appliesTo, findElementConfig, listElements, listServedEvents, listServiceBrokers, listSpecElements, listUnservedEvents, mergeElementConfig, pickElementIds, readElementConfig, referenceOf, type ServiceBroker } from './elements.js';
export { PLUGIN_ELEMENT_TYPES, type PluginElement, type PluginElementType, type PluginReference } from '@genara-io/model';
export { describePrismaDatabases, pickMigratedDatabases, pruneMigratedDatabases } from './migrated-databases.js';
export * from './list-types.js';
export * from './cron-jobs.js';
export * from './tools.js';
export * from './endpoints/index.js';

// The same digest the ChangeSet's expectedSha256 uses, so a client can hash its files exactly as the service does.
export { sha256 } from './util/hash.js';
