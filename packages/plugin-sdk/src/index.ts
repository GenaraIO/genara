export { GENARA_ENGINE_VERSION, TEMPLIFY_ENGINE_VERSION } from './engine-version.js';
export { definePlugin, type PluginModule } from './define-plugin.js';
export { PLUGIN_ICONS, type PluginIconName } from './plugin-icons.js';
export type {
  AppendWorkspace,
  AppliedPluginInfo,
  AppliedPlugins,
  JsonObject,
  JsonValue,
  OptionValue,
  PluginConfig,
  PluginContext,
  PluginWriteReport,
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
  configSchemaFor,
  defaultConfig,
  defineManifest,
  engineRange,
  MAX_TEXT_LENGTH,
  mergeConfig,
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
export { findServiceRuntime, mergeRuntime, rendersService, type ServiceRuntime } from './service-runtime.js';
export {
  declarationStyleRef,
  DeclarationStyleError,
  resolveDeclarationStyle,
  type DeclarationStyleOwner,
  type DeclarationStyleRef,
} from './declaration-style.js';
export { bumpKind, compareVersions, isValidRange, parseVersion, satisfies, type BumpKind, type Version } from './semver.js';
export * from './spec.js';

// The declaration vocabulary and renderer, shared with the template and the frontend. Also
// published as `@genara-io/plugin-sdk/declaration` — that subpath pulls in neither
// the kernel's node: imports nor zod, which is what lets a browser import it.
export * from './declaration/index.js';

// Rendering and AST helpers — libraries a plugin may use, not the plugin boundary.
export * from './render/directives.js';
export * from './render/placeholders.js';
export * from './render/renderer.js';
export * from './render/vocabulary.js';
export * from './ast/elements.js';
export * from './ast/imports.js';
export * from './ast/seams.js';

// The derived deployment graph lives here because plugins must not import each other to run.
export * from './graph.js';
export { buildAppGraph, buildAppUnits, buildDatabaseFiles, ciFileOf, mergeDatabaseFiles, SERVICES_LAYOUT_FROM, type AppGraph, type DatabaseFile, type AppUnit, type AppWorkload } from './apps.js';
export * from './databases.js';
export { pickMigratedDatabases, pruneMigratedDatabases } from './migrated-databases.js';
export * from './list-types.js';
export * from './cron-jobs.js';
export * from './tools.js';
export * from './endpoints/index.js';

// The kernel: one generation loop shared by the test harness and the service host.
export {
  applyStack,
  generateStack,
  type ApplyStackInput,
  type ApplyStackResult,
  type GenerateResult,
  type LoadedPlugin,
  type PluginRunReport,
} from './kernel/apply.js';
export { orderPlugins, validateStack, type ValidateContext } from './kernel/order.js';
export {
  generatableServiceIds,
  pinnedStack,
  renderProject,
  scopeOf,
  transitionProject,
  type RenderProjectInput,
  type RenderProjectResult,
  type TransitionProjectInput,
} from './kernel/render-project.js';
export { transitionStack, type TransitionStackInput, type TransitionStackResult } from './kernel/transition.js';
export { normalizePath, RecordingWorkspace } from './kernel/workspace.js';
export { MemoryStore } from './kernel/memory-store.js';
export { matchesOwnedPath } from './kernel/owned-paths.js';
export {
  applyChangeSet,
  applyChangeSetToWorkspace,
  diffRenders,
  syncChangeSet,
  unifiedDiff,
  type ApplyChangeSetResult,
  type ChangeOp,
  type ChangeSet,
  type Conflict,
  type ConflictReason,
  type EditBlock,
  type FileTree,
} from './kernel/change-set.js';
export { applyRefinements } from './kernel/refinements.js';
export { treeFingerprint } from './kernel/fingerprint.js';
export { tidy } from './kernel/tidy.js';
export { hashSpec } from './kernel/hash-spec.js';
export { canonicalJson, renderKey, type RenderKeyInput } from './kernel/render-key.js';
// The same digest the ChangeSet's expectedSha256 uses, so a client can hash its files exactly as the service does.
export { sha256 } from './util/hash.js';
export type { FileStore } from './kernel/file-store.js';
export { SPEC_SNAPSHOT_PATH } from './kernel/spec-snapshot.js';
export { resolveScope, SCOPE_KINDS, type ScopeKind } from './scope.js';
