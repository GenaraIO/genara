"use client";

import { use, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { LayoutGrid, List, Plus, X } from "lucide-react";
import { useAppRouter } from "@/utils/routes";
import {
  useDataTypes,
  useDataTypeReferences,
  useDataTypeView,
  DataTypeCard,
  DataTypeRow,
  DataTypeRowHeader,
  DataTypeModal,
  DeleteDataTypeDialog,
} from "@/features/data-type";
import { CardGridSkeleton, useProjectAddress, useProjectId } from "@/features/project";
import { ENUM_PARAM, ENUMS_TAB, EnumsTab, useEnums } from "@/features/enum";
import { apiErrorMessage } from "@/utils/apiError";
import { Select, Skeleton, Tabs, Textbox, Tooltip } from "@/components/ui";
import {
  DATA_TYPES_TAB_PARAM,
  NEW_RULE_SET,
  RULE_SET_PARAM,
  RULE_SETS_TAB,
  RuleSetsTab,
  useRuleSets,
} from "@/features/rule-set";
import { PageHeader } from "@/components/layout";
import { useT } from "@/i18n";
import styles from "./page.module.scss";
import { DataTypeResponse } from "@core/schemas/data-type";

interface PageProps {
  params: Promise<{ projectSlug: string }>;
}

const DEFAULT_DECLARATION_STYLE = "interface";

const VIEW_CHOICES = [
  { value: "grid", label: "dataTypes.cardView", Icon: LayoutGrid },
  { value: "list", label: "dataTypes.listView", Icon: List },
] as const;

function presentDataType(dataType: DataTypeResponse) {
  return {
    name: dataType.name,
    description: dataType.description,
    declarationStyle: dataType.declarationStyle ?? DEFAULT_DECLARATION_STYLE,
    fields: dataType.fields,
  };
}

const TYPES_TAB = "types";

const readTab = (value: string | null) =>
  value === RULE_SETS_TAB || value === ENUMS_TAB ? value : TYPES_TAB;

// The tab, the selected rule set and the open enum live in the URL, so a link can open one directly.
function useDataTypesTab() {
  const nextRouter = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = readTab(searchParams.get(DATA_TYPES_TAB_PARAM));
  const ruleSetId = searchParams.get(RULE_SET_PARAM);
  const enumId = searchParams.get(ENUM_PARAM);

  const navigate = (nextTab: string, selectedId: string | null = null) => {
    const query = new URLSearchParams();
    if (nextTab !== TYPES_TAB) query.set(DATA_TYPES_TAB_PARAM, nextTab);
    if (nextTab === RULE_SETS_TAB && selectedId) query.set(RULE_SET_PARAM, selectedId);
    if (nextTab === ENUMS_TAB && selectedId) query.set(ENUM_PARAM, selectedId);
    const search = query.toString();
    nextRouter.replace(search ? `${pathname}?${search}` : pathname, { scroll: false });
  };

  return { tab, ruleSetId, enumId, navigate };
}

export default function DataTypesPage({ params }: PageProps) {
  const { projectSlug } = use(params);
  const router = useAppRouter();
  const t = useT("pages");
  const tRuleSets = useT("ruleSets");
  const tEnum = useT("enum");
  const tDataType = useT("dataType");
  const [creatingEnum, setCreatingEnum] = useState(false);
  const { tab, ruleSetId, enumId, navigate } = useDataTypesTab();
  const [creatingDataType, setCreatingDataType] = useState(false);
  const [editingDataType, setEditingDataType] = useState<DataTypeResponse | null>(null);
  // Edit opens the dialog over the list, so the URL alone would not tell others which type it is.
  const [deletingDataType, setDeletingDataType] = useState<DataTypeResponse | null>(null);

  const projectId = useProjectId();
  // From the same two cached lookups the layout did: either half of the URL can be an alias.
  const { ref } = useProjectAddress(projectSlug);
  const { data: dataTypes = [], isLoading, error } = useDataTypes(projectId);
  const { data: usedByMap = {} } = useDataTypeReferences(projectId);
  const { data: ruleSets = [] } = useRuleSets(projectId);
  const { data: enums = [] } = useEnums(projectId);
  const {
    view,
    setView,
    search,
    setSearch,
    selectedStyles,
    setSelectedStyles,
    clearFilters,
  } = useDataTypeView();

  const declarationStyles = useMemo(
    () =>
      Array.from(new Set(dataTypes.map((dataType) => presentDataType(dataType).declarationStyle))).sort((a, b) =>
        a.localeCompare(b),
      ),
    [dataTypes],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();

    return dataTypes.filter((dataType) => {
      const { name, description, declarationStyle } = presentDataType(dataType);

      const matchesSearch =
        !query ||
        name.toLowerCase().includes(query) ||
        (description?.toLowerCase().includes(query) ?? false);
      const matchesStyle = selectedStyles.length === 0 || selectedStyles.includes(declarationStyle);

      return matchesSearch && matchesStyle;
    });
  }, [dataTypes, search, selectedStyles]);

  const hasActiveFilters = !!search || selectedStyles.length > 0;
  const hiddenCount = dataTypes.length - filtered.length;

  const openDataType = (dataType: DataTypeResponse) =>
    router.toProjectDataTypeDetail(ref, dataType.name);

  return (
    <div className={styles.container}>
      {creatingDataType && (
        <DataTypeModal projectId={projectId} onClose={() => setCreatingDataType(false)} />
      )}
      {editingDataType && (
        <DataTypeModal
          projectId={projectId}
          dataType={editingDataType}
          onClose={() => setEditingDataType(null)}
        />
      )}
      {deletingDataType && (
        <DeleteDataTypeDialog
          projectId={projectId}
          dataType={deletingDataType}
          onClose={() => setDeletingDataType(null)}
        />
      )}
      <PageHeader
        title={t("dataTypes.title")}
        subtitle={t("dataTypes.subtitle")}
        actions={
          <div className={styles.headerActions}>
            <button
              onClick={() => navigate(RULE_SETS_TAB, NEW_RULE_SET)}
              className={`${tab === RULE_SETS_TAB ? "cta-button" : "secondary-button"} medium-button`}>
              <Plus size={16} />
              {tRuleSets("create")}
            </button>
            <button
              onClick={() => {
                // Staying on the tab keeps an open enum and its unsaved edits behind the dialog.
                if (tab !== ENUMS_TAB) navigate(ENUMS_TAB);
                setCreatingEnum(true);
              }}
              className={`${tab === ENUMS_TAB ? "cta-button" : "secondary-button"} medium-button`}>
              <Plus size={16} />
              {tEnum("create")}
            </button>
            <button
              onClick={() => {
                navigate(TYPES_TAB);
                setCreatingDataType(true);
              }}
              className={`${tab === TYPES_TAB ? "cta-button" : "secondary-button"} medium-button`}>
              <Plus size={16} />
              {t("dataTypes.create")}
            </button>
          </div>
        }
      />

      <Tabs value={tab} onValueChange={(next) => navigate(next)}>
        <Tabs.List label={tRuleSets("tabs.label")} variant="underline" className={styles.tabs}>
          <Tabs.Tab value={TYPES_TAB}>
            {tRuleSets("tabs.types")}
            <Tabs.Count>{dataTypes.length}</Tabs.Count>
          </Tabs.Tab>
          <Tabs.Tab value={ENUMS_TAB}>
            {tRuleSets("tabs.enums")}
            <Tabs.Count>{enums.length}</Tabs.Count>
          </Tabs.Tab>
          <Tabs.Tab value={RULE_SETS_TAB}>
            {tRuleSets("tabs.ruleSets")}
            <Tabs.Count>{ruleSets.length}</Tabs.Count>
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value={RULE_SETS_TAB} className={styles.panel}>
          <RuleSetsTab
            projectId={projectId}
            projectRef={ref}
            selectedId={ruleSetId}
            onSelect={(id) => navigate(RULE_SETS_TAB, id)}
          />
        </Tabs.Panel>

        <Tabs.Panel value={ENUMS_TAB} className={styles.panel}>
          <EnumsTab
            projectId={projectId}
            projectRef={ref}
            selectedId={enumId}
            onSelect={(id) => navigate(ENUMS_TAB, id)}
            creating={creatingEnum}
            onCreatingChange={setCreatingEnum}
          />
        </Tabs.Panel>

        <Tabs.Panel value={TYPES_TAB} className={styles.panel}>
          <div className={styles.sectionContainer}>
            {isLoading ? (
              <Skeleton label={t("dataTypes.loading")}>
                <CardGridSkeleton />
              </Skeleton>
            ) : error ? (
              <p className={styles.errorText}>{apiErrorMessage(error)}</p>
            ) : dataTypes.length === 0 ? (
              <p className={styles.emptyText}>{t("dataTypes.empty")}</p>
            ) : (
              <>
                <div className={styles.filtersSection}>
                  <Textbox.SearchField
                    className={styles.searchWrapper}
                    placeholder={t("dataTypes.search")}
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />

                  {declarationStyles.length > 1 && (
                    <Select.Input
                      ariaLabel={t("dataTypes.style")}
                      prefix={t("dataTypes.style")}
                      placeholder={t("dataTypes.all")}
                      className={styles.styleFilter}
                      values={selectedStyles}
                      onValuesChange={setSelectedStyles}
                      options={declarationStyles.map((style) => ({
                        value: style,
                        label: style === "interface" || style === "type" ? tDataType(`style.${style}`) : style,
                      }))}
                    />
                  )}

                  <div className={styles.filtersRight}>
                    {hasActiveFilters && (
                      <Tooltip>
                        <Tooltip.Trigger>
                          <button type="button" onClick={clearFilters} className={styles.clearButton}>
                            <X size={13} aria-hidden />
                            {t("dataTypes.clear")}
                          </button>
                        </Tooltip.Trigger>
                        {hiddenCount > 0 && (
                          <Tooltip.Content>{t("dataTypes.hidden", { count: hiddenCount })}</Tooltip.Content>
                        )}
                      </Tooltip>
                    )}

                    <div className={styles.viewToggle}>
                      {VIEW_CHOICES.map(({ value, label, Icon }) => (
                        <Tooltip key={value}>
                          <Tooltip.Trigger>
                            <button
                              type="button"
                              className={`${styles.viewButton} ${view === value ? styles.viewButtonActive : ""}`}
                              onClick={() => setView(value)}
                              aria-pressed={view === value}
                              aria-label={t(label)}>
                              <Icon size={15} aria-hidden />
                            </button>
                          </Tooltip.Trigger>
                          <Tooltip.Content>{t(label)}</Tooltip.Content>
                        </Tooltip>
                      ))}
                    </div>
                  </div>
                </div>

                {view === "grid" ? (
                  <div className={styles.grid}>
                    {filtered.map((dataType) => (
                      <DataTypeCard
                        key={dataType.id}
                        dataType={presentDataType(dataType)}
                        usedBy={usedByMap[dataType.id] ?? []}
                        onClick={() => openDataType(dataType)}
                        onEdit={() => setEditingDataType(dataType)}
                        onDelete={() => setDeletingDataType(dataType)}
                      />
                    ))}
                  </div>
                ) : (
                  <div className={styles.list}>
                    <DataTypeRowHeader />
                    {filtered.map((dataType) => (
                      <DataTypeRow
                        key={dataType.id}
                        dataType={presentDataType(dataType)}
                        usedBy={usedByMap[dataType.id] ?? []}
                        onClick={() => openDataType(dataType)}
                        onEdit={() => setEditingDataType(dataType)}
                        onDelete={() => setDeletingDataType(dataType)}
                      />
                    ))}
                    {filtered.length === 0 && (
                      <div className={styles.listEmpty}>{t("dataTypes.noMatch")}</div>
                    )}
                  </div>
                )}

                {view === "grid" && filtered.length === 0 && (
                  <p className={styles.emptyText}>{t("dataTypes.noMatch")}</p>
                )}
              </>
            )}
          </div>
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
