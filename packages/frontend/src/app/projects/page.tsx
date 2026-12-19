"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import styles from "./page.module.scss";
import { Plus } from "lucide-react";
import { PageHeader } from "@/components/layout";
import { ROUTES, projectRef } from "@/utils/routes";
import { Modal } from "@/components/ui";
import {
  NewProjectTile,
  ProjectCard,
  ProjectCardSkeleton,
  ProjectListToolbar,
  ProjectTable,
  useProjectListView,
  type ProjectCardProps,
  type ProjectCardStackEntry,
  type ProjectListFilter,
  CreateProjectModal,
  DeleteProjectModal,
  DuplicateProjectModal,
  ProjectTrash,
  NoProjectsMatch,
  NoProjectsYet,
  useProjectPages,
  useProjectTrash,
  type ProjectResponse,
} from "@/features/project";
import {
  LanguageMark,
  listLanguagePluginIds,
  PluginMark,
  readStack,
  usePluginCatalog,
  type StackEntry,
} from "@/features/plugin";
import { useT, type MessageKey } from "@/i18n";
import { PROJECT_TEMPLATES } from "@core/utils/constants";
import type { CreateProjectInput } from "@core/schemas/project";

const FIRST_TEMPLATE = PROJECT_TEMPLATES.find((template) => template.id !== "blank")?.id ?? "blank";

const buildStackEntry = (entry: StackEntry): ProjectCardStackEntry => ({
  id: entry.id,
  label: entry.label,
  mark:
    entry.kind === "language" ? (
      <LanguageMark language={entry.id} size={16} />
    ) : (
      <PluginMark pluginId={entry.id} size={16} />
    ),
});

function ProjectsOverview() {
  const t = useT("pages");
  const router = useRouter();
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedFilter, setSelectedFilter] = useState<ProjectListFilter>("all");
  const [starredProjects, setStarredProjects] = useState<Set<string>>(new Set());
  const [deletingProject, setDeletingProject] = useState<ProjectResponse | null>(null);
  const [duplicatingProject, setDuplicatingProject] = useState<ProjectResponse | null>(null);
  const [createOpen, setCreateOpen] = useState(false);
  const [createTemplate, setCreateTemplate] = useState<CreateProjectInput["template"]>("blank");

  const { view, setView, sort, setSort } = useProjectListView();
  const [selectedLanguages, setSelectedLanguages] = useState<string[]>([]);
  const [selectedTags, setSelectedTags] = useState<string[]>([]);
  const { data: catalog = [] } = usePluginCatalog();

  const [debouncedSearch, setDebouncedSearch] = useState("");
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(searchQuery.trim()), 250);
    return () => clearTimeout(timer);
  }, [searchQuery]);
  const languagePluginIds = useMemo(
    () => listLanguagePluginIds(selectedLanguages, catalog),
    [selectedLanguages, catalog],
  );
  const {
    data: pages,
    isLoading: listLoading,
    hasNextPage,
    isFetchingNextPage,
    fetchNextPage,
  } = useProjectPages(
    { search: debouncedSearch, tags: selectedTags, pluginIds: languagePluginIds, sort },
  );
  const isLoading = listLoading;
  const projects = useMemo(() => pages?.pages.flatMap((page) => page.data), [pages]);
  const total = pages?.pages[0]?.total ?? 0;
  const facets = pages?.pages[0]?.facets;
  const languageOptions = useMemo(
    () =>
      readStack(facets?.pluginIds ?? [], catalog)
        .filter((entry) => entry.kind === "language")
        .map((entry) => ({
          value: entry.id,
          label: entry.label,
          icon: <LanguageMark language={entry.id} size={13} />,
        })),
    [facets, catalog],
  );
  const tagOptions = useMemo(
    () => (facets?.tags ?? []).map((tag) => ({ value: tag, label: `#${tag}` })),
    [facets],
  );
  const hasFacetFilter = selectedLanguages.length > 0 || selectedTags.length > 0;
  const facetFilterLabel = [
    ...selectedLanguages.map(
      (id) => languageOptions.find((option) => option.value === id)?.label ?? id,
    ),
    ...selectedTags.map((tag) => `#${tag}`),
  ].join(", ");
  const projectHref = (project: ProjectResponse): string => ROUTES.project(projectRef(project.slug));

  const openSettings = (projectId: string) => {
    const project = projects?.find((p) => p.id === projectId);
    if (project) router.push(ROUTES.projectSettings(projectRef(project.slug)));
  };

  const toggleStar = (projectId: string) => {
    setStarredProjects((prev) => {
      const next = new Set(prev);
      next.has(projectId) ? next.delete(projectId) : next.add(projectId);
      return next;
    });
  };

  const openCreate = (template: CreateProjectInput["template"]) => {
    setCreateTemplate(template);
    setCreateOpen(true);
  };

  // The search runs server-side (debouncedSearch), so `projects` is already narrowed by it.
  const filteredProjects = projects?.filter(
    (project) =>
      selectedFilter === "all" || (selectedFilter === "starred" && starredProjects.has(project.id)),
  );
  // A trash that is not empty keeps the filter row, or someone with only deleted projects could not reach it.
  const { data: trash, isLoading: trashLoading } = useProjectTrash();
  const hasNoProjects =
    !isLoading &&
    !trashLoading &&
    !searchQuery &&
    !debouncedSearch &&
    !hasFacetFilter &&
    projects?.length === 0 &&
    (trash?.length ?? 0) === 0;

  const buildCardProps = (project: ProjectResponse): ProjectCardProps => ({
    project: {
      id: project.id,
      name: project.name,
      slug: project.slug,
      description: project.description ?? "",
      starred: starredProjects.has(project.id),
      tags: project.tags ?? [],
      stack: readStack(project.pluginIds ?? [], catalog).map(buildStackEntry),
      serviceCount: project.serviceCount ?? 0,
      endpointCount: project.endpointCount ?? 0,
      updatedAt: project.updatedAt,
    },
    onToggleStar: toggleStar,
    onEdit: (p) => openSettings(p.id),
    onDelete: (id) => setDeletingProject(projects?.find((p) => p.id === id) ?? null),
    onDuplicate: (id) => setDuplicatingProject(projects?.find((p) => p.id === id) ?? null),
    href: projectHref(project),
  });

  const projectList = (
    <>
      {hasNoProjects ? (
        <NoProjectsYet
          onCreate={() => openCreate("blank")}
          onTemplate={() => openCreate(FIRST_TEMPLATE)}
        />
      ) : (
        <>
          <ProjectListToolbar
            search={searchQuery}
            onSearchChange={setSearchQuery}
            filter={selectedFilter}
            onFilterChange={setSelectedFilter}
            languages={selectedLanguages}
            onLanguagesChange={setSelectedLanguages}
            languageOptions={languageOptions}
            tags={selectedTags}
            onTagsChange={setSelectedTags}
            tagOptions={tagOptions}
            sort={sort}
            onSortChange={setSort}
            view={view}
            onViewChange={setView}
            onReset={() => {
              setSearchQuery("");
              setSelectedFilter("all");
              setSelectedLanguages([]);
              setSelectedTags([]);
            }}
          />

          {selectedFilter === "trash" ? (
            <ProjectTrash search={searchQuery} />
          ) : (
            <div>
              {view === "list" && !isLoading ? (
                filteredProjects &&
                filteredProjects.length > 0 && (
                  <ProjectTable sort={sort} onSortChange={setSort}>
                    {filteredProjects.map((project) => (
                      <ProjectTable.Row key={project.id} {...buildCardProps(project)} />
                    ))}
                  </ProjectTable>
                )
              ) : (
                <div className={styles.projectsGrid}>
                  {isLoading
                    ? Array.from({ length: 6 }).map((_, i) => <ProjectCardSkeleton key={i} />)
                    : filteredProjects?.map((project) => (
                        <ProjectCard key={project.id} {...buildCardProps(project)} />
                      ))}
                  {!isLoading && (filteredProjects?.length ?? 0) > 0 && (
                    <NewProjectTile
                      onCreate={() => openCreate("blank")}
                    />
                  )}
                </div>
              )}

              {!isLoading && projects && projects.length > 0 && (
                <div className={styles.pager}>
                  <span className={styles.pagerCount}>
                    {t("projects.shown", { shown: projects.length, total })}
                  </span>
                  {hasNextPage && (
                    <button
                      type="button"
                      className="secondary-button small-button"
                      onClick={() => fetchNextPage()}
                      disabled={isFetchingNextPage}>
                      {t("projects.loadMore")}
                    </button>
                  )}
                </div>
              )}

              {!isLoading && filteredProjects?.length === 0 && (
                  <NoProjectsMatch
                    query={searchQuery}
                    filter={
                      selectedFilter !== "all"
                        ? t(`projects.${selectedFilter}` as MessageKey<"pages">)
                        : hasFacetFilter
                          ? facetFilterLabel
                          : null
                    }
                    matchesInAll={total}
                    onShowAll={() => {
                      setSelectedFilter("all");
                      setSelectedLanguages([]);
                      setSelectedTags([]);
                    }}
                    onClearSearch={() => setSearchQuery("")}
                  />
              )}
            </div>
          )}
        </>
      )}
    </>
  );

  return (
    <div className={styles.container}>
      <DeleteProjectModal project={deletingProject} onClose={() => setDeletingProject(null)} />
      <DuplicateProjectModal
        project={duplicatingProject}
        onClose={() => setDuplicatingProject(null)}
      />
      <Modal open={createOpen} onOpenChange={setCreateOpen}>
        {/* Keyed so a card that preselects a template starts the form fresh. */}
        <CreateProjectModal key={createTemplate} initialTemplate={createTemplate} />

        <main className={`${styles.mainContent} ${hasNoProjects ? styles.mainContentEmpty : ""}`}>
          <PageHeader
            title={t("projects.title")}
            subtitle={t("projects.subtitle")}
            actions={
              <div className={styles.headerActions}>
                <Modal.Trigger onClick={() => setCreateTemplate("blank")}>
                  <button className="cta-button medium-button">
                    <Plus size={16} />
                    {t("projects.new")}
                  </button>
                </Modal.Trigger>
              </div>
            }
          />

          {projectList}
        </main>
      </Modal>
    </div>
  );
}

export default function ProjectsPage() {
  return <ProjectsOverview />;
}
