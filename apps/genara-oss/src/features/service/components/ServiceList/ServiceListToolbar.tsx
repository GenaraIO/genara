"use client";

import { useState } from "react";
import { ListFilter, SquareCheckBig } from "lucide-react";
import { Select, Textbox, Tooltip, type SelectOption } from "@/components/ui";
import { PluginMark, type FrameworkOption } from "@/features/plugin";
import { useT } from "@/i18n";
import {
  ACCESS_FILTERS,
  ALL,
  NO_DATABASE,
  SERVICE_SORTS,
  countActiveFilters,
  isAccessFilter,
  isServiceSort,
  type ServiceListDatabase,
  type ServiceListFilters,
  type ServiceSort,
} from "../../list/rows";
import ServiceFilterSheet from "./ServiceFilterSheet";
import styles from "./ServiceList.module.scss";

export interface ServiceFilterOptions {
  framework: SelectOption[];
  access: SelectOption[];
  database: SelectOption[];
  sort: SelectOption[];
}

interface ServiceListToolbarProps {
  filters: ServiceListFilters;
  onFiltersChange: (filters: ServiceListFilters) => void;
  sort: ServiceSort;
  onSortChange: (sort: ServiceSort) => void;
  frameworks: FrameworkOption[];
  databases: ServiceListDatabase[];
  resultCount: number;
  canSelect: boolean;
  isSelecting: boolean;
  onSelectToggle: () => void;
}

function useFilterOptions(frameworks: FrameworkOption[], databases: ServiceListDatabase[]): ServiceFilterOptions {
  const t = useT("pages");
  const all = { value: ALL, label: t("services.filter.all") };
  return {
    framework: frameworks.map((framework) => ({
      value: framework.id,
      label: framework.name,
      icon: <PluginMark pluginId={framework.id} size={14} />,
    })),
    access: ACCESS_FILTERS.map((access) => (access === "all" ? all : { value: access, label: t(`services.access.${access}`) })),
    database: [
      all,
      ...databases.map((database) => ({ value: database.id, label: database.name })),
      { value: NO_DATABASE, label: t("services.filter.noDatabase") },
    ],
    sort: SERVICE_SORTS.map((sort) => ({ value: sort, label: t(`services.sort.${sort}`) })),
  };
}

export default function ServiceListToolbar(props: ServiceListToolbarProps) {
  const t = useT("pages");
  const tService = useT("service");
  const [isSheetOpen, setIsSheetOpen] = useState(false);
  const options = useFilterOptions(props.frameworks, props.databases);
  const set = (patch: Partial<ServiceListFilters>) => props.onFiltersChange({ ...props.filters, ...patch });
  const activeCount = countActiveFilters(props.filters);

  return (
    <div className={styles.toolbar}>
      <Textbox.SearchField
        className={styles.search}
        placeholder={t("services.search")}
        value={props.filters.query}
        onChange={(event) => set({ query: event.target.value })}
      />
      <div className={styles.facets}>
        <Select.Input
          ariaLabel={t("services.frameworkLabel")}
          prefix={t("services.filter.framework")}
          className={styles.facet}
          placeholder={t("services.filter.all")}
          values={props.filters.framework}
          onValuesChange={(framework) => set({ framework })}
          options={options.framework}
        />
        <Select.Input
          ariaLabel={t("services.accessLabel")}
          prefix={t("services.filter.access")}
          className={styles.facet}
          value={props.filters.access}
          onValueChange={(access) => isAccessFilter(access) && set({ access })}
          options={options.access}
        />
        {props.databases.length > 0 && (
          <Select.Input
            ariaLabel={t("services.databaseLabel")}
            prefix={t("services.filter.database")}
            className={styles.facet}
            value={props.filters.database}
            onValueChange={(database) => set({ database })}
            options={options.database}
          />
        )}
      </div>
      {props.canSelect && (
        <span className={styles.selectSlot}>
          <Tooltip>
            <Tooltip.Trigger>
              <button
                type="button"
                className={`secondary-button medium-button ${styles.selectToggle}`}
                aria-pressed={props.isSelecting}
                aria-label={props.isSelecting ? tService("select.done") : tService("select.start")}
                onClick={props.onSelectToggle}>
                <SquareCheckBig size={15} aria-hidden className={props.isSelecting ? styles.selectIconOff : ""} />
                <span className={styles.selectLabel}>
                  {props.isSelecting ? tService("select.done") : tService("select.start")}
                </span>
              </button>
            </Tooltip.Trigger>
            <Tooltip.Content>{props.isSelecting ? tService("bulk.closeHint") : tService("select.hint")}</Tooltip.Content>
          </Tooltip>
        </span>
      )}
      <Select.Input
        ariaLabel={t("services.sortLabel")}
        prefix={t("services.filter.sort")}
        className={`${styles.facet} ${styles.sort}`}
        value={props.sort}
        onValueChange={(sort) => isServiceSort(sort) && props.onSortChange(sort)}
        options={options.sort}
      />
      <button
        type="button"
        className={`secondary-button medium-button ${styles.sheetToggle}`}
        aria-label={t("services.filtersOpen")}
        onClick={() => setIsSheetOpen(true)}>
        <ListFilter size={16} aria-hidden />
        {activeCount > 0 && <span className={styles.sheetBadge}>{activeCount}</span>}
      </button>
      {isSheetOpen && (
        <ServiceFilterSheet
          options={options}
          showDatabase={props.databases.length > 0}
          filters={props.filters}
          onFiltersChange={props.onFiltersChange}
          sort={props.sort}
          onSortChange={props.onSortChange}
          resultCount={props.resultCount}
          onClose={() => setIsSheetOpen(false)}
        />
      )}
    </div>
  );
}
