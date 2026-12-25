// The kernel: one generation loop shared by the test harness and the service host.
export {
  applyStack,
  generateStack,
  isPinnedAs,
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
export { changedRegions, linesOf, mergeLines, type MergeClash, type MergeResult } from './kernel/merge.js';
export { applyRefinements } from './kernel/refinements.js';
export { treeFingerprint } from './kernel/fingerprint.js';
export { tidy } from './kernel/tidy.js';
export { hashSpec } from './kernel/hash-spec.js';
export { canonicalJson, renderKey, type RenderKeyInput } from './kernel/render-key.js';
// The same digest the ChangeSet's expectedSha256 uses, so a client can hash its files exactly as the service does.
export type { FileStore } from './kernel/file-store.js';
export { SPEC_SNAPSHOT_PATH } from './kernel/spec-snapshot.js';
