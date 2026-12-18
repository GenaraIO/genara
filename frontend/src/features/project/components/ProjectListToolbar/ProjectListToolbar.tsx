"use client";

import { FilterX, LayoutGrid, List, Search, Star, Trash2, X } from "lucide-react";
import { useT } from "@/i18n";
import { Select, Tabs, Textbox, Tooltip, type SelectOption } from "@/components/ui";
import { PROJECT_LIST_SORTS, type ProjectListSort } from "../../api";
import type { ProjectListView } from "../../listView";
import styles from "./ProjectListToolbar.module.scss";

export type ProjectListFilter = "all" | "starred" | "trash";

const FILTERS: ProjectListFilter[] = ["all", "starred", "trash"];
const FILTER_ICONS = { all: null, starred: <Star size={14} />, trash: <Trash2 size={14} /> };

const isFilter = (value: string): value is ProjectListFilter => FILTERS.includes(value as ProjectListFilter);
const isSort = (value: string): value is ProjectListSort => PROJECT_LIST_SORTS.includes(value as ProjectListSort);
const isView = (value: string): value is ProjectListView => value === "grid" || value === "list";

interface ProjectListToolbarProps {
  search: string;
  onSearchChange: (search: string) => void;
  filter: ProjectListFilter;
  onFilterChange: (filter: ProjectListFilter) => void;
  languages: string[];
  onLanguagesChange: (languages: string[]) => void;
  languageOptions: SelectOption[];
  tags: string[];
  onTagsChange: (tags: string[]) => void;
  tagOptions: SelectOption[];
  sort: ProjectListSort;
  onSortChange: (sort: ProjectListSort) => void;
  view: ProjectListView;
  onViewChange: (view: ProjectListView) => void;
  /** Search, tab, language and tags back to their start; the sort stays. */
  onReset: () => void;
}

/** Search and filters on the left, sort and view on the right, as in the design. */
export default function ProjectListToolbar(props: ProjectListToolbarProps) {
  const t = useT("pages");
  const inTrash = props.filter === "trash";
  const filtered =
    props.search !== "" || props.filter !== "all" || props.languages.length > 0 || props.tags.length > 0;

  return (
    <div className={styles.toolbar}>
      <div className={styles.filters}>
        <Textbox.InputWrapper className={styles.search}>
          <Search size={16} className={styles.searchIcon} />
          <Textbox.Input
            type="text"
            placeholder={t("projects.search")}
            value={props.search}
            onChange={(event) => props.onSearchChange(event.target.value)}
          />
          {props.search && (
            <button
              type="button"
              className={styles.searchClear}
              aria-label={t("projects.noMatch.clear")}
              onClick={() => props.onSearchChange("")}>
              <X size={14} />
            </button>
          )}
        </Textbox.InputWrapper>

        <Tabs
          className={styles.segments}
          value={props.filter}
          onValueChange={(value) => isFilter(value) && props.onFilterChange(value)}>
          <Tabs.List label={t("projects.filterLabel")}>
            {FILTERS.map((filter) => (
              <Tabs.Tab key={filter} value={filter}>
                {FILTER_ICONS[filter]}
                {t(`projects.${filter}`)}
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs>

        {!inTrash && (
          <>
            <Select.Input
              ariaLabel={t("projects.languageLabel")}
              className={styles.facet}
              placeholder={t("projects.language")}
              values={props.languages}
              onValuesChange={props.onLanguagesChange}
              options={props.languageOptions}
              maxVisibleChips={1}
            />
            <Select.Input
              ariaLabel={t("projects.tagsLabel")}
              className={styles.facet}
              placeholder={t("projects.tags")}
              values={props.tags}
              onValuesChange={props.onTagsChange}
              options={props.tagOptions}
              maxVisibleChips={1}
            />
          </>
        )}

        {filtered && (
          <Tooltip>
            <Tooltip.Trigger>
              <button
                type="button"
                className={`secondary-button small-button ${styles.reset}`}
                aria-label={t("projects.resetFilters")}
                onClick={props.onReset}>
                <FilterX size={14} aria-hidden="true" />
                <span className={styles.resetLabel}>{t("projects.resetFilters")}</span>
              </button>
            </Tooltip.Trigger>
            <Tooltip.Content>{t("projects.resetFilters")}</Tooltip.Content>
          </Tooltip>
        )}
      </div>

      {!inTrash && (
        <div className={styles.arrange}>
          <Select.Input
            ariaLabel={t("projects.sortLabel")}
            className={styles.sort}
            value={props.sort}
            onValueChange={(value) => isSort(value) && props.onSortChange(value)}
            options={PROJECT_LIST_SORTS.map((sort) => ({ value: sort, label: t(`projects.sort.${sort}`) }))}
          />
          <Tabs
            className={styles.segments}
            value={props.view}
            onValueChange={(value) => isView(value) && props.onViewChange(value)}>
            <Tabs.List label={t("projects.viewLabel")}>
              <Tabs.Tab value="grid" title={t("projects.viewCards")}>
                <LayoutGrid size={15} aria-label={t("projects.viewCards")} />
              </Tabs.Tab>
              <Tabs.Tab value="list" title={t("projects.viewList")}>
                <List size={15} aria-label={t("projects.viewList")} />
              </Tabs.Tab>
            </Tabs.List>
          </Tabs>
        </div>
      )}
    </div>
  );
}
