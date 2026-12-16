"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronRight, Lock, Puzzle, Upload, X } from "lucide-react";
import { Tabs } from "@/components/ui";
import { apiErrorMessage } from "@/utils/apiError";
import {
  FACET_KEYS,
  buildPluginFacets,
  formatFacetLabel,
  listFacetValues,
  listStackFilters,
  matchesFacets,
  matchesSearchText,
  parseSearchQuery,
  readProjectStack,
  toggleFilter,
  worksWithStack,
  type FacetFilter,
} from "../../facets";
import { buildFrameworkFit, listFrameworks } from "../../frameworks";
import { usePlugins } from "../../hooks";
import { buildPluginFilters, isInstalled, matchesPluginFilter } from "../../presentation";
import type { Plugin } from "../../types";
import CategoryChips from "../CategoryChips/CategoryChips";
import { usePluginSave } from "../PluginDialogs/usePluginSave";
import PluginFilters from "../PluginFilters/PluginFilters";
import PluginGrid from "../PluginGrid/PluginGrid";
import PluginSearch from "../PluginSearch/PluginSearch";
import { PluginGridSkeleton } from "../PluginSkeleton/PluginSkeleton";
import YourPlugins from "../YourPlugins/YourPlugins";
import { useT } from "@/i18n";
import styles from "./PluginWorkspace.module.scss";

export const PLUGIN_VIEWS = ["installed", "browse", "yours"] as const;
export type PluginView = (typeof PLUGIN_VIEWS)[number];

const SHELF_SIZE = 4;

interface PluginWorkspaceProps {
  projectId: string;
  view: PluginView;
  category: string;
  /** A framework plugin id: browse shows only the plugins that work with it. */
  framework?: string;
  onNavigate: (view: PluginView, category: string, framework?: string) => void;
  pluginHref: (pluginId: string) => string;
}

export default function PluginWorkspace({
  projectId,
  view,
  category,
  framework,
  onNavigate,
  pluginHref,
}: PluginWorkspaceProps) {
  const { data: catalog = [], isLoading, error } = usePlugins(projectId);
  const actions = usePluginSave(projectId, catalog);

  const t = useT("plugin");
  const [search, setSearch] = useState("");
  const [filters, setFilters] = useState<FacetFilter[]>([]);
  const [worksWith, setWorksWith] = useState(true);
  const searchRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "/" || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest("input, textarea, select, [contenteditable='true'], dialog")) return;
      if (!searchRef.current) return;
      event.preventDefault();
      searchRef.current.focus();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const installedCount = catalog.filter(isInstalled).length;
  const query = parseSearchQuery(search).text.toLowerCase();

  const facets = useMemo(() => buildPluginFacets(catalog), [catalog]);
  const stack = useMemo(() => readProjectStack(catalog, facets), [catalog, facets]);
  const facetLabels = useMemo(
    () =>
      new Map(
        catalog.map((plugin) => {
          const own = facets.get(plugin.manifest.id);
          const labels = FACET_KEYS.flatMap((key) =>
            [...(own?.[key] ?? [])].map((id) => formatFacetLabel({ key, id }, catalog)),
          );
          return [plugin.manifest.id, labels];
        }),
      ),
    [catalog, facets],
  );
  const matches = (plugin: Plugin) =>
    matchesFacets(facets.get(plugin.manifest.id), filters) &&
    matchesSearchText(plugin, query, facetLabels.get(plugin.manifest.id) ?? []);

  const scopeFramework = useMemo(
    () => listFrameworks(catalog).find((option) => option.id === framework),
    [catalog, framework],
  );
  const browsable = useMemo(() => {
    const fits = scopeFramework ? buildFrameworkFit(catalog) : undefined;
    const scoped = scopeFramework
      ? catalog.filter(
          (plugin) =>
            plugin.manifest.id !== scopeFramework.id && fits!(plugin.manifest, scopeFramework),
        )
      : catalog;
    return worksWith
      ? scoped.filter((plugin) => worksWithStack(plugin, facets.get(plugin.manifest.id), stack))
      : scoped;
  }, [catalog, scopeFramework, worksWith, facets, stack]);
  const installedPlugins = useMemo(() => catalog.filter(isInstalled), [catalog]);
  const browseValues = useMemo(
    () => listFacetValues(browsable, facets, catalog),
    [browsable, facets, catalog],
  );
  const installedValues = useMemo(
    () => listFacetValues(installedPlugins, facets, catalog),
    [installedPlugins, facets, catalog],
  );

  const chips = useMemo(
    () =>
      buildPluginFilters(browsable, installedCount).filter((filter) => filter.id !== "installed"),
    [browsable, installedCount],
  );
  const activeCategory = chips.some((chip) => chip.id === category) ? category : "all";
  // The framework filter rides along on every move inside the page, until it is cleared.
  const navigate = (nextView: PluginView, nextCategory: string) =>
    scopeFramework
      ? onNavigate(nextView, nextCategory, scopeFramework.id)
      : onNavigate(nextView, nextCategory);

  const installedMatches = installedPlugins.filter(matches);
  const browseScoped = browsable.filter(matches);
  const browseMatches = browseScoped.filter((plugin) =>
    matchesPluginFilter(plugin, activeCategory),
  );
  const shelves = chips
    .filter((chip) => chip.id !== "all")
    .map((chip) => ({
      ...chip,
      plugins: browseScoped.filter((plugin) => matchesPluginFilter(plugin, chip.id)),
    }))
    .filter((shelf) => shelf.plugins.length > 0);

  const gridProps = {
    catalog,
    pluginHref,
    isPendingFor: actions.isPendingFor,
    onInstall: (plugin: Plugin) =>
      actions.save(
        plugin.manifest.id,
        { enabled: true },
        t("detail.installed", { name: plugin.manifest.displayName ?? plugin.manifest.id }),
      ),
  };

  const noMatch = (
    <div className={styles.empty}>
      <Puzzle size={18} />
      <p>
        {query
          ? t("ws.noMatch", { query: parseSearchQuery(search).text })
          : filters.length > 0
            ? t("ws.noFilterMatch")
            : t("ws.empty")}
      </p>
    </div>
  );

  const searchField = (values: typeof browseValues, total: number) => (
    <PluginSearch
      inputRef={searchRef}
      text={search}
      onTextChange={setSearch}
      filters={filters}
      onFiltersChange={setFilters}
      values={values}
      formatLabel={(filter) => formatFacetLabel(filter, catalog)}
      placeholder={t("search.placeholder", { count: total })}
    />
  );

  return (
    <div className={styles.container}>
      <header className={styles.header}>
        <div className={styles.headerText}>
          <h1 className={styles.title}>{t("ws.title")}</h1>
          <p className={styles.subtitle}>
            {view === "yours"
              ? t("ws.yoursSubtitle")
              : t("ws.subtitle", { total: catalog.length, installed: installedCount })}
          </p>
        </div>
        {view === "yours" && (
          <button type="button" className={styles.uploadButton} disabled title={t("ws.uploadSoon")}>
            <Upload size={13} />
            {t("ws.upload")}
          </button>
        )}
      </header>

      <Tabs value={view} onValueChange={(next) => navigate(next as PluginView, activeCategory)}>
        <Tabs.List label={t("ws.views")} variant="underline">
          <Tabs.Tab value="installed">
            {t("ws.installed")}
            <Tabs.Count>{installedCount}</Tabs.Count>
          </Tabs.Tab>
          <Tabs.Tab value="browse">
            {t("ws.browse")}
            <Tabs.Count>{browsable.length}</Tabs.Count>
          </Tabs.Tab>
          <Tabs.Tab value="yours">
            <Lock size={12} />
            {t("ws.yours")}
            <Tabs.Count>0</Tabs.Count>
          </Tabs.Tab>
        </Tabs.List>

        {isLoading ? (
          <div className={styles.panel}>
            <PluginGridSkeleton />
          </div>
        ) : error ? (
          <p className={styles.error}>{apiErrorMessage(error)}</p>
        ) : (
          <>
            <Tabs.Panel value="installed" className={styles.panel}>
              {installedCount > 0 && searchField(installedValues, installedCount)}
              {installedMatches.length > 0 ? (
                <PluginGrid {...gridProps} plugins={installedMatches} />
              ) : installedCount > 0 ? (
                noMatch
              ) : (
                <div className={styles.empty}>
                  <Puzzle size={18} />
                  <p>{t("ws.nothingInstalled")}</p>
                  <button
                    type="button"
                    className={styles.linkButton}
                    onClick={() => navigate("browse", activeCategory)}>
                    {t("ws.browsePlugins")}
                  </button>
                </div>
              )}
            </Tabs.Panel>
            <Tabs.Panel value="browse" className={styles.panel}>
              <div className={styles.browse}>
                <PluginFilters
                  worksWith={worksWith}
                  onWorksWithChange={setWorksWith}
                  stack={listStackFilters(stack)}
                  formatLabel={(filter) => formatFacetLabel(filter, catalog)}
                  onEditStack={() => navigate("installed", activeCategory)}
                  values={browseValues}
                  filters={filters}
                  onToggle={(filter) => setFilters(toggleFilter(filters, filter))}
                  onClear={() => {
                    setFilters([]);
                    setSearch("");
                    setWorksWith(true);
                  }}
                />
                <div className={styles.results}>
                  <CategoryChips
                    chips={chips}
                    active={activeCategory}
                    onChange={(next) => navigate("browse", next)}
                  />
                  {searchField(browseValues, browsable.length)}
                  {scopeFramework && (
                    <p className={styles.scope}>
                      <span>{t("ws.frameworkScope", { framework: scopeFramework.name })}</span>
                      <button
                        type="button"
                        className={styles.scopeClear}
                        aria-label={t("ws.clearFramework")}
                        title={t("ws.clearFramework")}
                        onClick={() => onNavigate("browse", activeCategory)}>
                        <X size={12} aria-hidden />
                      </button>
                    </p>
                  )}
                  {activeCategory !== "all" ? (
                    browseMatches.length > 0 ? (
                      <PluginGrid {...gridProps} plugins={browseMatches} />
                    ) : (
                      noMatch
                    )
                  ) : shelves.length > 0 ? (
                    shelves.map((shelf) => (
                      <section key={shelf.id} className={styles.shelf} aria-label={shelf.label}>
                        <header className={styles.shelfHeader}>
                          <h2 className={styles.shelfTitle}>{shelf.label}</h2>
                          <span className={styles.shelfCount}>{shelf.plugins.length}</span>
                          {shelf.plugins.length > SHELF_SIZE && (
                            <button
                              type="button"
                              className={styles.seeAll}
                              onClick={() => navigate("browse", shelf.id)}>
                              {t("ws.seeAll", { count: shelf.plugins.length })}
                              <ChevronRight size={11} />
                            </button>
                          )}
                        </header>
                        <PluginGrid {...gridProps} plugins={shelf.plugins.slice(0, SHELF_SIZE)} />
                      </section>
                    ))
                  ) : (
                    noMatch
                  )}
                </div>
              </div>
            </Tabs.Panel>
            <Tabs.Panel value="yours" className={styles.panel}>
              <YourPlugins />
            </Tabs.Panel>
          </>
        )}
      </Tabs>
    </div>
  );
}
