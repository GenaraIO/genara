"use client";

import { ChipGroup, Modal } from "@/components/ui";
import { useT } from "@/i18n";
import { ALL, EMPTY_FILTERS, isAccessFilter, isServiceSort, type ServiceListFilters, type ServiceSort } from "../../list/rows";
import type { ServiceFilterOptions } from "./ServiceListToolbar";
import styles from "./ServiceList.module.scss";

interface ServiceFilterSheetProps {
  options: ServiceFilterOptions;
  showDatabase: boolean;
  filters: ServiceListFilters;
  onFiltersChange: (filters: ServiceListFilters) => void;
  sort: ServiceSort;
  onSortChange: (sort: ServiceSort) => void;
  resultCount: number;
  onClose: () => void;
}

export default function ServiceFilterSheet(props: ServiceFilterSheetProps) {
  const t = useT("pages");
  const set = (patch: Partial<ServiceListFilters>) => props.onFiltersChange({ ...props.filters, ...patch });
  const picked = props.filters.framework;
  const toggleFramework = (framework: string) => {
    if (framework === ALL) return set({ framework: [] });
    set({ framework: picked.includes(framework) ? picked.filter((id) => id !== framework) : [...picked, framework] });
  };

  return (
    <Modal open onOpenChange={(open) => !open && props.onClose()}>
      <Modal.Content className={styles.sheet} label={t("services.filtersTitle")}>
        <div className={styles.sheetHead}>
          <h2 className={styles.sheetTitle}>{t("services.filtersTitle")}</h2>
          <button
            type="button"
            className={styles.sheetReset}
            onClick={() => props.onFiltersChange({ ...EMPTY_FILTERS, query: props.filters.query })}>
            {t("services.filtersReset")}
          </button>
        </div>
        <div className={styles.sheetBody}>
          <ChipGroup
            id="service-filter-framework"
            label={t("services.filter.framework")}
            options={[{ value: ALL, label: t("services.filter.all") }, ...props.options.framework]}
            selected={picked.length > 0 ? picked : [ALL]}
            onToggle={toggleFramework}
          />
          <ChipGroup
            id="service-filter-access"
            label={t("services.filter.access")}
            options={props.options.access}
            selected={[props.filters.access]}
            onToggle={(access) => isAccessFilter(access) && set({ access })}
          />
          {props.showDatabase && (
            <ChipGroup
              id="service-filter-database"
              label={t("services.filter.database")}
              options={props.options.database}
              selected={[props.filters.database]}
              onToggle={(database) => set({ database })}
            />
          )}
          <ChipGroup
            id="service-filter-sort"
            label={t("services.filter.sort")}
            options={props.options.sort}
            selected={[props.sort]}
            onToggle={(sort) => isServiceSort(sort) && props.onSortChange(sort)}
          />
        </div>
        <button type="button" className={`cta-button medium-button ${styles.sheetShow}`} onClick={props.onClose}>
          {t("services.filtersShow", { count: props.resultCount })}
        </button>
      </Modal.Content>
    </Modal>
  );
}
