"use client";

import { useState, use, useEffect, useMemo } from "react";
import type { MouseEvent as ReactMouseEvent } from "react";
import { Plus, ChevronsDownUp, ChevronsUpDown, Layers, SquareCheckBig, X } from "lucide-react";
import styles from "./page.module.scss";
import { Checkbox, Select, Textbox, Tooltip } from "@/components/ui";
import { PageHeader } from "@/components/layout";
import { useServices } from "@/features/service";
import {
  useProjectEndpoints,
  useEndpointSelection,
  EndpointModal,
  EndpointSelectionBar,
  EndpointBulkDeleteDialog,
  type BulkEndpoint,
  type EndpointResponse,
} from "@/features/endpoint";
import { useProjectId } from "@/features/project";
import { endpointGroup, GroupChevron, useCollapsedGroups } from "@/features/service-detail";
import { HTTP_METHODS } from "@core/utils/constants";
import { methodBadgeClassName } from "@/utils/methodBadge";
import { errorText, useT, type MessageKey } from "@/i18n";

interface PageProps {
  params: Promise<{ projectSlug: string }>;
}

export default function EndpointsPage({ params }: PageProps) {
  use(params);
  const t = useT("pages");
  const tCommon = useT("common");
  const tUi = useT("ui");
  const tEndpoint = useT("endpoint");

  const projectId = useProjectId();
  const { data: services = [], isError: servicesError } = useServices(projectId);
  const serviceIds = useMemo(() => services.map((s) => s.id), [services]);
  const { endpointsByService, isError: endpointsError } = useProjectEndpoints(projectId, serviceIds);
  const isError = servicesError || endpointsError;

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingEndpoint, setEditingEndpoint] =
    useState<EndpointResponse | null>(null);
  const [search, setSearch] = useState("");
  const [selectedMethods, setSelectedMethods] = useState<string[]>([]);
  const [selectedServices, setSelectedServices] = useState<string[]>([]);
  const [grouping, setGrouping] = useState<Grouping>("none");
  const [bulkDeleting, setBulkDeleting] = useState<BulkEndpoint[] | null>(null);

  // Read after mount: reading localStorage during render causes a hydration mismatch.
  useEffect(() => {
    try {
      const stored = window.localStorage.getItem(GROUPING_KEY);
      if (GROUPINGS.some(([id]) => id === stored)) setGrouping(stored as Grouping);
    } catch {
      // Blocked store: stay ungrouped.
    }
  }, []);

  const changeGrouping = (next: Grouping) => {
    setGrouping(next);
    try {
      window.localStorage.setItem(GROUPING_KEY, next);
    } catch {
      // Private mode or full quota: the choice just does not survive reloads.
    }
  };

  const allEndpoints = useMemo(() => {
    const serviceMap = Object.fromEntries(services.map((s) => [s.id, s.name]));
    return Object.entries(endpointsByService).flatMap(
      ([serviceId, endpoints]) =>
        endpoints.map((e) => ({
          ...e,
          service: serviceMap[serviceId] ?? serviceId,
          serviceId,
        })),
    );
  }, [endpointsByService, services]);

  const endpointIds = useMemo(() => allEndpoints.map((endpoint) => endpoint.id), [allEndpoints]);
  const selection = useEndpointSelection({
    endpointIds,
    shortcuts: !isCreateModalOpen && !editingEndpoint && !bulkDeleting,
  });
  const selectedEndpoints = allEndpoints.filter((endpoint) => selection.selectedIds.includes(endpoint.id));

  const allGroupKeys = useMemo(
    () => (grouping === "none" ? [] : groupBy(allEndpoints, grouping).map((group) => group.key)),
    [allEndpoints, grouping],
  );
  const groupsUi = useCollapsedGroups(allGroupKeys);

  const allServiceNames = Array.from(
    new Set(allEndpoints.map((e) => e.service)),
  );

  const filtered = allEndpoints.filter((endpoint) => {
    const matchesSearch =
      endpoint.name.toLowerCase().includes(search.toLowerCase()) ||
      endpoint.path.toLowerCase().includes(search.toLowerCase());
    const matchesMethod =
      selectedMethods.length === 0 || selectedMethods.includes(endpoint.method);
    const matchesService =
      selectedServices.length === 0 ||
      selectedServices.includes(endpoint.service);
    return matchesSearch && matchesMethod && matchesService;
  });

  const groups = grouping === "none" ? [] : groupBy(filtered, grouping);
  const allVisibleSelected = filtered.every((endpoint) => selection.isChecked(endpoint.id));
  // Picks every endpoint in the list, folded or not; on a full list it lets them all go.
  const toggleGroup = (ids: string[], isAllChecked: boolean) =>
    selection.replace(
      isAllChecked
        ? selection.selectedIds.filter((id) => !ids.includes(id))
        : [...selection.selectedIds, ...ids],
    );
  const selectVisible = () =>
    selection.replace([...selection.selectedIds, ...filtered.map((endpoint) => endpoint.id)]);

  const hasActiveFilters =
    search || selectedMethods.length > 0 || selectedServices.length > 0;
  const hiddenCount = allEndpoints.length - filtered.length;

  const renderRow = (endpoint: (typeof allEndpoints)[number]) => (
    <a
      key={endpoint.id}
      onClick={() => (selection.isSelecting ? selection.toggle(endpoint.id) : setEditingEndpoint(endpoint))}
      className={`${styles.tableRow} ${selection.isChecked(endpoint.id) ? styles.rowChecked : ""}`}
    >
      {selection.isSelecting && (
        <span className={styles.check} onClick={stopPropagation}>
          <Checkbox>
            <Checkbox.Input
              checked={selection.isChecked(endpoint.id)}
              onChange={() => selection.toggle(endpoint.id)}
              aria-label={tEndpoint("select.row", { name: `${endpoint.method} ${endpoint.path}` })}
            />
            <Checkbox.Indicator />
          </Checkbox>
        </span>
      )}
      <span
        className={`${styles.methodBadge} ${styles[methodBadgeClassName(endpoint.method)] ?? ""}`}
      >
        {endpoint.method}
      </span>
      <span className={styles.pathCell}>{endpoint.path}</span>
      <span className={styles.nameCell}>{endpoint.name}</span>
      <span className={styles.serviceCell} title={endpoint.service}>
        <Layers size={13} aria-hidden />
        <span className={styles.serviceName}>{endpoint.service}</span>
      </span>
    </a>
  );

  const clearFilters = () => {
    setSearch("");
    setSelectedMethods([]);
    setSelectedServices([]);
  };

  return (
    <div className={styles.container}>
      {isCreateModalOpen && (
        <EndpointModal
          projectId={projectId}
          onClose={() => setIsCreateModalOpen(false)}
        />
      )}
      {editingEndpoint && (
        <EndpointModal
          projectId={projectId}
          endpoint={editingEndpoint}
          onClose={() => setEditingEndpoint(null)}
        />
      )}
      {bulkDeleting && (
        <EndpointBulkDeleteDialog
          projectId={projectId}
          endpoints={bulkDeleting}
          onClose={(refusedIds) => {
            setBulkDeleting(null);
            selection.replace(refusedIds);
          }}
        />
      )}
      <PageHeader
        title={t("endpoints.title")}
        subtitle={t("endpoints.subtitle", { shown: filtered.length, total: allEndpoints.length })}
        actions={
          <button
            onClick={() => setIsCreateModalOpen(true)}
            className="cta-button medium-button"
          >
            <Plus size={16} />
            {t("endpoints.new")}
          </button>
        }
      />

      {isError && <p className={styles.errorText}>{errorText("ERR_CLIENT_ENDPOINTS_LOAD_FAILED")}</p>}

      <div className={styles.filtersSection}>
        <Textbox.SearchField
          className={styles.searchWrapper}
          placeholder={t("endpoints.search")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />

        <Select.Input
          ariaLabel={t("endpoints.method")}
          prefix={t("endpoints.method")}
          placeholder={tCommon("filterAll")}
          className={styles.filterSelect}
          values={selectedMethods}
          onValuesChange={setSelectedMethods}
          options={HTTP_METHODS.map((method) => ({ value: method, label: method }))}
        />

        <Select.Input
          ariaLabel={t("endpoints.service")}
          prefix={t("endpoints.service")}
          placeholder={tCommon("filterAll")}
          className={styles.filterSelect}
          values={selectedServices}
          onValuesChange={setSelectedServices}
          options={allServiceNames.map((service) => ({ value: service, label: service }))}>
          <Select.Search placeholder={t("endpoints.searchServices")} />
          <Select.Options />
          {selectedServices.length > 0 && (
            <Select.Footer onSelect={() => setSelectedServices([])}>{tUi("select.clear")}</Select.Footer>
          )}
        </Select.Input>

        <div className={styles.filtersRight}>
          {hasActiveFilters && (
            <button onClick={clearFilters} className={styles.clearButton}>
              <X size={13} />
              {tCommon("clearFilters")}
              {hiddenCount > 0 && (
                <span className={styles.hiddenCount}>{tCommon("hidden", { count: hiddenCount })}</span>
              )}
            </button>
          )}
          <div className={styles.groupBar}>
            <span className={styles.groupBarLabel}>{t("endpoints.groupBy")}</span>
            <div className={styles.segmented} role="group" aria-label={t("endpoints.groupLabel")}>
              {GROUPINGS.map(([id, label]) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={grouping === id}
                  className={`${styles.segment} ${grouping === id ? styles.segmentActive : ""}`}
                  onClick={() => changeGrouping(id)}
                >
                  {t(label)}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={groupsUi.toggleAll}
              disabled={grouping === "none"}
              className={`${styles.filterButton} ${styles.toggleAllButton}`}
              aria-label={groupsUi.toggleAllLabel}
              title={grouping === "none" ? t("endpoints.groupHint") : groupsUi.toggleAllLabel}
            >
              {groupsUi.anyClosed ? (
                <ChevronsUpDown size={14} />
              ) : (
                <ChevronsDownUp size={14} />
              )}
              <span className={styles.toggleAllLabel}>{groupsUi.toggleAllLabel}</span>
            </button>
          </div>
          {allEndpoints.length > 0 && (
            <Tooltip>
              <Tooltip.Trigger>
                <button
                  type="button"
                  className={`secondary-button medium-button ${styles.selectToggle}`}
                  aria-pressed={selection.isSelecting}
                  aria-label={selection.isSelecting ? tEndpoint("select.done") : tEndpoint("select.start")}
                  onClick={selection.isSelecting ? selection.stop : selection.start}
                >
                  <SquareCheckBig size={15} aria-hidden />
                  <span className={styles.selectLabel}>
                    {selection.isSelecting ? tEndpoint("select.done") : tEndpoint("select.start")}
                  </span>
                </button>
              </Tooltip.Trigger>
              <Tooltip.Content>
                {selection.isSelecting ? tEndpoint("bulk.closeHint") : tEndpoint("select.hint")}
              </Tooltip.Content>
            </Tooltip>
          )}
        </div>
      </div>

      <div className={`${styles.table} ${selection.isSelecting ? styles.selecting : ""}`}>
        <div className={styles.tableHeader}>
          {selection.isSelecting && (
            <span className={styles.check}>
              <Checkbox>
                <Checkbox.Input
                  checked={filtered.length > 0 && allVisibleSelected}
                  indeterminate={!allVisibleSelected && filtered.some((endpoint) => selection.isChecked(endpoint.id))}
                  disabled={filtered.length === 0}
                  onChange={() => toggleGroup(filtered.map((endpoint) => endpoint.id), allVisibleSelected)}
                  aria-label={tEndpoint("select.all")}
                />
                <Checkbox.Indicator />
              </Checkbox>
            </span>
          )}
          <span className={styles.tableHeaderCell}>{t("endpoints.method")}</span>
          <span className={styles.tableHeaderCell}>{t("endpoints.path")}</span>
          <span className={styles.tableHeaderCell}>{t("endpoints.name")}</span>
          <span className={styles.tableHeaderCell}>{t("endpoints.service")}</span>
        </div>

        {grouping === "none"
          ? filtered.map(renderRow)
          : groups.map((group) => {
              const open = groupsUi.isOpen(group.key);
              const groupIds = group.endpoints.map((endpoint) => endpoint.id);
              const checkedCount = groupIds.filter(selection.isChecked).length;
              const isGroupChecked = checkedCount === groupIds.length;
              return (
                <div key={group.key}>
                  <div className={styles.groupHeader}>
                    {selection.isSelecting && (
                      <span className={styles.check}>
                        <Checkbox>
                          <Checkbox.Input
                            checked={isGroupChecked}
                            indeterminate={checkedCount > 0 && !isGroupChecked}
                            onChange={() => toggleGroup(groupIds, isGroupChecked)}
                            aria-label={tEndpoint("select.group", { name: group.name })}
                          />
                          <Checkbox.Indicator />
                        </Checkbox>
                      </span>
                    )}
                    <button
                      type="button"
                      className={styles.groupToggle}
                      aria-expanded={open}
                      title={group.name}
                      onClick={() => groupsUi.toggle(group.key)}
                    >
                      <GroupChevron open={open} />
                      {grouping === "service" && <Layers size={13} className={styles.groupIcon} />}
                      <span className={`${styles.groupName} ${grouping === "path" ? styles.groupNameMono : ""}`}>
                        {group.name}
                      </span>
                      <span className={styles.groupCount}>{group.endpoints.length}</span>
                    </button>
                  </div>
                  {open && group.endpoints.map(renderRow)}
                </div>
              );
            })}

        {filtered.length === 0 && !isError && (
          <div className={styles.emptyState}>
            <p>{t("endpoints.empty")}</p>
          </div>
        )}
      </div>

      {selection.isSelecting && (
        <EndpointSelectionBar
          count={selectedEndpoints.length}
          selectAllCount={allVisibleSelected ? undefined : filtered.length}
          onSelectAll={selectVisible}
          onDeselectAll={() => selection.replace([])}
          onDelete={() => setBulkDeleting(selectedEndpoints)}
          onDone={selection.stop}
        />
      )}
    </div>
  );
}

const stopPropagation = (event: ReactMouseEvent) => event.stopPropagation();

type Grouping = "none" | "path" | "service";

const GROUPING_KEY = "genara.endpoints.grouping";

const GROUPINGS: [Grouping, MessageKey<"pages">][] = [
  ["none", "endpoints.none"],
  ["path", "endpoints.path"],
  ["service", "endpoints.service"],
];

function groupBy<T extends { path: string; service: string }>(
  endpoints: T[],
  grouping: Exclude<Grouping, "none">,
) {
  const groups = new Map<string, T[]>();
  for (const endpoint of endpoints) {
    const name = grouping === "path" ? endpointGroup(endpoint.path) : endpoint.service;
    groups.set(name, [...(groups.get(name) ?? []), endpoint]);
  }
  return [...groups].map(([name, grouped]) => ({ key: `${grouping}:${name}`, name, endpoints: grouped }));
}
