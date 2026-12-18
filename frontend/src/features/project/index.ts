// The foundational slice: it also owns the shared history/versioning types.
export {
  useProject,
  useProjects,
  useProjectPages,
  useProjectTrash,
  useProjectActivity,
  useProjectBySlug,
  useVersionRestore,
  useEntityRemove,
  useProjectMutations,
} from "./hooks";

export { isProjectUnavailable } from "./projectAccess";

export {
  readRecentProjects,
  recordRecentProject,
  clearRecentProjects,
  partitionProjects,
  type SwitcherEntry,
} from "./recentProjects";

export { useProjectAddress, type ProjectAddress } from "./useProjectRef";

export { ProjectIdProvider, useProjectId } from "./project-id-context";

export { default as CreateProjectModal } from "./components/CreateProjectModal";
export { default as DeleteProjectModal } from "./components/DeleteProjectModal";
export { default as DuplicateProjectModal } from "./components/DuplicateProjectModal";
export { default as ProjectTrash } from "./components/ProjectTrash/ProjectTrash";
export { default as ProjectCard, ProjectCardSkeleton } from "./components/ProjectCard";
export { default as NewProjectTile } from "./components/NewProjectTile/NewProjectTile";
export { default as ProjectTable } from "./components/ProjectTable/ProjectTable";
export {
  default as ProjectListToolbar,
  type ProjectListFilter,
} from "./components/ProjectListToolbar/ProjectListToolbar";
export { useProjectListView, type ProjectListView } from "./listView";
export type { ProjectCardProps } from "./components/ProjectCard/ProjectCard";
export { PROJECT_LIST_SORTS, type ProjectListSort } from "./api";
export type { ProjectCardStackEntry } from "./components/ProjectCard/ProjectCard";
export { NoProjectsYet, NoProjectsMatch } from "./components/ProjectsEmptyState/ProjectsEmptyState";
export { default as ProjectUnavailable } from "./components/ProjectUnavailable/ProjectUnavailable";
export { default as ProjectSkeleton } from "./components/ProjectSkeleton/ProjectSkeleton";
export type { ProjectSkeletonVariant } from "./components/ProjectSkeleton/ProjectSkeleton";
export { pickSkeletonVariant } from "./components/ProjectSkeleton/pickSkeletonVariant";
export {
  CardGridSkeleton,
  HistoryFeedSkeleton,
  ListRowsSkeleton,
} from "./components/ProjectSkeleton/SkeletonParts";
export { default as ProjectGeneralSettings } from "./components/ProjectGeneralSettings/ProjectGeneralSettings";
export { default as ProjectDangerZone } from "./components/ProjectDangerZone/ProjectDangerZone";
export { default as ProjectDuplicate } from "./components/ProjectDuplicate/ProjectDuplicate";

export type {
  ProjectResponse,
  FindProjectsResponse,
  ActivityAction,
  ActivityEntityType,
  FieldDiff,
  DiffLine,
  ActivityFeedEntry,
  ActivityFilters,
  EntityVersion,
  RestoreResult,
  TrashedProject,
} from "./types";
