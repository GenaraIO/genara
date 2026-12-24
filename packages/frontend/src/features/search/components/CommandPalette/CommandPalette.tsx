"use client";

import { useEffect, useMemo, useState, type KeyboardEvent, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  Search,
  Layers,
  Code,
  Database,
  SlidersHorizontal,
  GitBranch,
  Zap,
  Cog,
  User,
  Boxes,
  FolderOpen,
} from "lucide-react";
import styles from "./CommandPalette.module.scss";
import { useModalDialog } from "@/components/ui";
import { useT } from "@/i18n";
import {
  partitionProjects,
  readRecentProjects,
  useProjects,
  type SwitcherEntry,
} from "@/features/project";
import { useSearch } from "../../hooks";
import { ROUTES, projectRef as buildProjectRef, type ProjectRef } from "@/utils/routes";
import type { SearchResult, SearchResultType } from "@core/schemas/search";

interface CommandPaletteProps {
  projectId: string;
  projectRef: ProjectRef;
  onClose: () => void;
}

const GROUP_ICONS: Record<SearchResultType, typeof Search> = {
  service: Layers,
  endpoint: Code,
  "data-type": Database,
  variable: SlidersHorizontal,
  flow: GitBranch,
  event: Zap,
  function: Cog,
  actor: User,
  workload: Boxes,
};

const PROJECT_HITS = 5;

type Item =
  | { kind: "project"; key: string; entry: SwitcherEntry }
  | { kind: "result"; key: string; result: SearchResult };

function resultHref(ref: ProjectRef, result: SearchResult): string {
  switch (result.type) {
    case "service":
      return ROUTES.projectService(ref, result.id);
    case "data-type":
      return ROUTES.projectDataTypeDetail(ref, result.id);
    case "variable":
      return ROUTES.projectEnvironmentVariable(ref, result.title);
    case "endpoint":
      return ROUTES.projectEndpoints(ref);
    case "flow":
      return ROUTES.projectFlow(ref, result.id);
    case "event":
      return ROUTES.projectEvents(ref);
    case "function":
      return result.serviceId ? ROUTES.projectService(ref, result.serviceId) : ROUTES.projectFunctions(ref);
    case "actor":
      return ROUTES.projectActors(ref);
    case "workload":
      return ROUTES.projectWorkloads(ref);
  }
}

export default function CommandPalette({ projectId, projectRef, onClose }: CommandPaletteProps) {
  const t = useT("search");
  const router = useRouter();
  const dialog = useModalDialog(onClose);
  const [query, setQuery] = useState("");
  const [debouncedQuery, setDebouncedQuery] = useState("");
  const [activeIndex, setActiveIndex] = useState(0);

  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQuery(query), 150);
    return () => clearTimeout(timer);
  }, [query]);

  const { data: fetched, isFetching } = useSearch(projectId, debouncedQuery);
  // placeholderData keeps the last answer around; an emptied field must not show it.
  const results = useMemo(
    () => (debouncedQuery.trim() ? (fetched ?? []) : []),
    [debouncedQuery, fetched],
  );

  const { data: projects } = useProjects();
  const [recent] = useState(readRecentProjects);

  // The current project is where the reader already is.
  const projectHits = useMemo(() => {
    const entries = (projects ?? []).flatMap((p) => {
      const ref = buildProjectRef(p.slug);
      return ref !== projectRef ? [{ ref, name: p.name, slug: p.slug }] : [];
    });
    const { recent: top, rest } = partitionProjects(entries, recent, query);
    return (query.trim() ? rest : top).slice(0, PROJECT_HITS);
  }, [projects, recent, query, projectRef]);

  const grouped = useMemo(() => {
    const groups = new Map<SearchResultType, SearchResult[]>();
    for (const result of results) {
      const list = groups.get(result.type) ?? [];
      list.push(result);
      groups.set(result.type, list);
    }
    return groups;
  }, [results]);

  const items = useMemo<Item[]>(
    () => [
      ...projectHits.map((entry) => ({ kind: "project" as const, key: `p-${entry.ref}`, entry })),
      ...[...grouped.values()]
        .flat()
        .map((result) => ({ kind: "result" as const, key: `${result.type}-${result.id}`, result })),
    ],
    [projectHits, grouped],
  );

  // Keyed on content, not identity: a refetch with the same rows must not reset the highlight.
  const itemKeys = items.map((item) => item.key).join("\n");
  useEffect(() => {
    setActiveIndex(0);
  }, [itemKeys]);

  const open = (item: Item) => {
    router.push(
      item.kind === "project"
        ? ROUTES.project(item.entry.ref as ProjectRef)
        : resultHref(projectRef, item.result),
    );
    onClose();
  };

  const handleKeyDown = (event: KeyboardEvent) => {
    if (items.length === 0) return;
    if (event.key === "ArrowDown") {
      event.preventDefault();
      setActiveIndex((i) => (i + 1) % items.length);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      setActiveIndex((i) => (i - 1 + items.length) % items.length);
    } else if (event.key === "Enter") {
      event.preventDefault();
      open(items[activeIndex]);
    }
  };

  const itemIndex = new Map(items.map((item, i) => [item.key, i]));

  const row = (key: string, icon: ReactNode, title: string, subtitle?: string) => {
    const index = itemIndex.get(key) ?? 0;
    return (
      <button
        key={key}
        className={index === activeIndex ? `${styles.result} ${styles.resultActive}` : styles.result}
        onMouseEnter={() => setActiveIndex(index)}
        onClick={() => open(items[index])}>
        {icon}
        <span className={styles.resultTitle}>{title}</span>
        {subtitle && <span className={styles.resultSubtitle}>{subtitle}</span>}
      </button>
    );
  };

  return (
    <dialog className={styles.backdrop} {...dialog}>
      <div className={styles.panel} onClick={(e) => e.stopPropagation()}>
        <div className={styles.inputRow}>
          <Search size={16} className={styles.searchIcon} />
          <input
            autoFocus
            className={styles.input}
            placeholder={t("placeholder")}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={handleKeyDown}
          />
          <kbd className={styles.escHint}>{t("esc")}</kbd>
        </div>

        <div className={styles.results}>
          {debouncedQuery && !isFetching && items.length === 0 && (
            <p className={styles.emptyState}>{t("noResults", { query: debouncedQuery })}</p>
          )}

          {!query && projectHits.length === 0 && (
            <p className={styles.emptyState}>{t("startTyping")}</p>
          )}

          {projectHits.length > 0 && (
            <div className={styles.group}>
              <p className={styles.groupLabel}>{query ? t("projects") : t("recentProjects")}</p>
              {projectHits.map((entry) =>
                row(
                  `p-${entry.ref}`,
                  <FolderOpen size={14} className={styles.resultIcon} />,
                  entry.name,
                  entry.slug,
                ),
              )}
            </div>
          )}

          {[...grouped.entries()].map(([type, list]) => {
            const Icon = GROUP_ICONS[type];
            return (
              <div key={type} className={styles.group}>
                <p className={styles.groupLabel}>{t(`group.${type}`)}</p>
                {list.map((result) =>
                  row(
                    `${result.type}-${result.id}`,
                    <Icon size={14} className={styles.resultIcon} />,
                    result.title,
                    result.subtitle,
                  ),
                )}
              </div>
            );
          })}
        </div>

        <div className={styles.footer}>
          <span className={styles.footerHint}>
            <kbd>↑↓</kbd> {t("navigate")}
          </span>
          <span className={styles.footerHint}>
            <kbd>↵</kbd> {t("open")}
          </span>
        </div>
      </div>
    </dialog>
  );
}
