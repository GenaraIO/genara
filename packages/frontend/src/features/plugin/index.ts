export {
  usePluginCatalog,
  usePlugins,
  usePluginMutations,
  usePluginDeclarationContributors,
  usePluginDeclarationStyles,
  usePluginDataTypes,
  usePinnedManifests,
  useInstalledDeclarationContributors,
} from "./hooks";

export { buildPinKey, listOutdatedPins, pickInstalledManifest, type PluginPin } from "./pins";

export {
  collectDataTypes,
  collectDeclarationStyles,
  collectInstalledContributors,
  dataTypesUsingPluginStyles,
  declarationContributors,
} from "./contributions";

export { findListTypes, type ListTypeOffer } from "./list-types";

export {
  canDeselect,
  covers,
  currentSelection,
  pickIcons,
  scopeUpdates,
  servicePlugins,
} from "./serviceScope";

export type { ScopePlan, ScopeUpdate, ServiceScopePlugin } from "./serviceScope";

export {
  buildFrameworkFit,
  filterFrameworkPlugins,
  findServiceFramework,
  listFrameworks,
  pickDefaultFramework,
  readLanguage,
} from "./frameworks";

export type { FrameworkOption, FrameworkPlugins } from "./frameworks";

export { listLanguagePluginIds, readStack, type StackEntry } from "./stack";

export { default as ServicePluginPicker } from "./components/ServicePluginPicker/ServicePluginPicker";

export { default as PluginCard } from "./components/PluginCard/PluginCard";
export { EngineIcon, LanguageMark, PluginMark, default as PluginIcon } from "./components/PluginIcon/PluginIcon";
export { default as PluginCatalog } from "./components/PluginCatalog/PluginCatalog";
export { default as PluginDetail } from "./components/PluginDetail/PluginDetail";
export {
  default as PluginWorkspace,
  PLUGIN_VIEWS,
  type PluginView,
} from "./components/PluginWorkspace/PluginWorkspace";
export { default as PluginDrawer } from "./components/PluginDrawer/PluginDrawer";
export { PluginGridSkeleton, PluginPageSkeleton } from "./components/PluginSkeleton/PluginSkeleton";
export { default as PluginFilterTabs } from "./components/PluginFilterTabs/PluginFilterTabs";
export { default as RemovePluginModal } from "./components/RemovePluginModal/RemovePluginModal";

export {
  UNCATEGORIZED,
  buildPluginFilters,
  categoryLabel,
  filterCategory,
  isInstalled,
  manifestOptions,
  manifestRules,
  matchesPluginFilter,
  ownedPaths,
  scopeLabel,
  appliesToServices,
} from "./presentation";

export { hasUpdate } from "./detail";

export { buildPluginTree, filterPluginTree, flattenPluginTree } from "./tree";

export type { FlatPluginTreeRow, PluginTreeNode } from "./tree";

export type { PluginFilter } from "./components/PluginFilterTabs/PluginFilterTabs";
export type { ScopeService } from "./components/PluginServiceScope/PluginServiceScope";

export { PLUGIN_CATEGORIES } from "./types";

export type {
  Plugin,
  PluginCategory,
  PluginIconUrls,
  PluginManifest,
  PluginInstallation,
  PluginVersion,
  PluginCatalogStatus,
  PluginOption,
  PluginOptionValue,
  PluginRule,
  RuleSeverity,
  UpdatePluginRequest,
  ContributedDataType,
  ContributedDeclarationStyle,
  DataTypeContribution,
  DeclarationStyleContribution,
  PluginContributes,
  PersistenceContribution,
} from "./types";

export { default as PluginRunLog, type PluginRunLogProps } from "./components/PluginRunLog/PluginRunLog";
