"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ArrowRightLeft, Plus, Cog, Pencil, Trash2 } from "lucide-react";
import styles from "./page.module.scss";
import {
  useCronJobs,
  useProjectFunctions,
  DeleteFunctionDialog,
  CronJobsTab,
  FunctionModal,
  type CronJobEditing,
  type FunctionResponse,
} from "@/features/function";
import { useDataTypes } from "@/features/data-type";
import { useServices } from "@/features/service";
import { useProjectId } from "@/features/project";
import { PageHeader } from "@/components/layout";
import { ContextMenu, EntityList, Select, Tabs, Textbox } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import { LIST_SORTS, isListSort, sortList, type ListSort } from "@/utils/listSort";

const ALL_SERVICES = "all";
const FUNCTIONS_TAB = "functions";
const CRON_JOBS_TAB = "cron-jobs";

// The tab lives in the URL, so a link can open the jobs directly.
function useFunctionsTab() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = searchParams.get("tab") === CRON_JOBS_TAB ? CRON_JOBS_TAB : FUNCTIONS_TAB;

  const navigate = (next: string) => {
    router.replace(next === CRON_JOBS_TAB ? `${pathname}?tab=${CRON_JOBS_TAB}` : pathname, { scroll: false });
  };

  return { tab, navigate };
}

export default function FunctionsPage() {
  const t = useT("pages");
  const tCommon = useT("common");
  const projectId = useProjectId();
  const { tab, navigate } = useFunctionsTab();
  const { data: functions = [], isLoading, isError } = useProjectFunctions(projectId);
  const { data: dataTypes = [] } = useDataTypes(projectId);
  const { data: services = [] } = useServices(projectId);
  const { data: cronJobs = [] } = useCronJobs(projectId);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingFunction, setEditingFunction] = useState<FunctionResponse | null>(null);
  const [deletingFunction, setDeletingFunction] = useState<FunctionResponse | null>(null);
  const [cronJobEditing, setCronJobEditing] = useState<CronJobEditing>(null);
  const [search, setSearch] = useState("");
  const [serviceFilter, setServiceFilter] = useState(ALL_SERVICES);
  const [sort, setSort] = useState<ListSort>("name");


  const ownerLabel = (fn: FunctionResponse) => services.find((s) => s.id === fn.serviceId)?.name ?? fn.serviceId;
  const typeName = (id: string | null) => (id ? (dataTypes.find((dataType) => dataType.id === id)?.name ?? id) : "—");

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const matching = functions.filter(
      (fn) =>
        (serviceFilter === ALL_SERVICES || fn.serviceId === serviceFilter) &&
        (!query || fn.name.toLowerCase().includes(query) || fn.description.toLowerCase().includes(query)),
    );
    return sortList(matching, sort);
  }, [functions, search, serviceFilter, sort]);


  return (
    <div className={styles.container}>
      {isCreateModalOpen && <FunctionModal projectId={projectId} onClose={() => setIsCreateModalOpen(false)} />}
      {editingFunction && <FunctionModal projectId={projectId} fn={editingFunction} onClose={() => setEditingFunction(null)} />}
      {deletingFunction && (
        <DeleteFunctionDialog projectId={projectId} fn={deletingFunction} onClose={() => setDeletingFunction(null)} />
      )}

      <PageHeader
        title={t("functions.title")}
        subtitle={t("functions.subtitle")}
        actions={
          tab === CRON_JOBS_TAB ? (
            <button onClick={() => setCronJobEditing({})} className="cta-button medium-button">
              <Plus size={16} />
              {t("functions.createCronJob")}
            </button>
          ) : (
            <button onClick={() => setIsCreateModalOpen(true)} className="cta-button medium-button">
              <Plus size={16} />
              {t("functions.create")}
            </button>
          )
        }
      />

      <Tabs value={tab} onValueChange={navigate}>
        <Tabs.List label={t("functions.tabsLabel")} variant="underline" className={styles.tabs}>
          <Tabs.Tab value={FUNCTIONS_TAB}>
            {t("functions.title")}
            <Tabs.Count>{functions.length}</Tabs.Count>
          </Tabs.Tab>
          <Tabs.Tab value={CRON_JOBS_TAB}>
            {t("functions.cronJobs")}
            <Tabs.Count>{cronJobs.length}</Tabs.Count>
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value={CRON_JOBS_TAB} className={styles.panel}>
          <CronJobsTab projectId={projectId} editing={cronJobEditing} onEditingChange={setCronJobEditing} />
        </Tabs.Panel>

        <Tabs.Panel value={FUNCTIONS_TAB} className={styles.panel}>
          <div className={styles.filtersSection}>
            <Textbox.SearchField
              className={styles.searchWrapper}
              placeholder={t("functions.search")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select.Input
              ariaLabel={t("functions.serviceLabel")}
              className={styles.serviceFilter}
              value={serviceFilter}
              onValueChange={setServiceFilter}
              options={[
                { value: ALL_SERVICES, label: t("functions.allServices") },
                ...services.map((service) => ({ value: service.id, label: service.name })),
              ]}>
              <Select.Search placeholder={t("endpoints.searchServices")} />
              <Select.Options emptyText={tCommon("noMatches")} />
            </Select.Input>
            <Select.Input
              ariaLabel={t("functions.sortLabel")}
              className={styles.sortSelect}
              value={sort}
              onValueChange={(value) => {
                if (isListSort(value)) setSort(value);
              }}
              options={LIST_SORTS}
            />
          </div>

          {isLoading && <Textbox.Helper>{tCommon("loading")}</Textbox.Helper>}
          {isError && <Textbox.Error>{errorText("ERR_CLIENT_FUNCTIONS_LOAD_FAILED")}</Textbox.Error>}
          {!isLoading && !isError && functions.length === 0 && (
            <Textbox.Helper>{t("functions.empty")}</Textbox.Helper>
          )}
          {functions.length > 0 && filtered.length === 0 && (
            <Textbox.Helper>{t("functions.noMatch")}</Textbox.Helper>
          )}

          {filtered.length > 0 && (
            <EntityList>
              {filtered.map((fn) => (
                <EntityList.Row key={fn.id} onClick={() => setEditingFunction(fn)}>
                  <EntityList.Info>
                    <EntityList.Title>
                      <EntityList.Name>{fn.name}</EntityList.Name>
                      <EntityList.Badge>
                        <Cog size={12} /> {ownerLabel(fn)}
                      </EntityList.Badge>
                      <EntityList.Badge>
                        <ArrowRightLeft size={12} /> {typeName(fn.inputDataTypeId)} → {typeName(fn.outputDataTypeId)}
                      </EntityList.Badge>
                    </EntityList.Title>
                    {fn.description && <EntityList.Description>{fn.description}</EntityList.Description>}
                  </EntityList.Info>
                  <EntityList.Actions>
                    <ContextMenu>
                      <ContextMenu.Trigger trigger="click" align="end">
                        <EntityList.MenuButton label={tCommon("options")} />
                      </ContextMenu.Trigger>
                      <ContextMenu.Content>
                        <ContextMenu.Item icon={<Pencil size={14} />} onClick={() => setEditingFunction(fn)}>
                          {tCommon("action.edit")}
                        </ContextMenu.Item>
                        <ContextMenu.Separator />
                        <ContextMenu.DestructiveItem icon={<Trash2 size={14} />} onClick={() => setDeletingFunction(fn)}>
                          {t("functions.delete")}
                        </ContextMenu.DestructiveItem>
                      </ContextMenu.Content>
                    </ContextMenu>
                  </EntityList.Actions>
                </EntityList.Row>
              ))}
            </EntityList>
          )}
        </Tabs.Panel>
      </Tabs>
    </div>
  );
}
