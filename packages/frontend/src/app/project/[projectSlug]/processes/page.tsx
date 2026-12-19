"use client";

import { useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus, Cog, Pencil, Trash2 } from "lucide-react";
import styles from "./page.module.scss";
import {
  useCronJobs,
  useProjectProcesses,
  DeleteProcessDialog,
  CronJobsTab,
  ProcessModal,
  ownerKey,
  ownerOf,
  type CronJobEditing,
  type ProcessResponse,
} from "@/features/process";
import { useServices } from "@/features/service";
import { useProjectId } from "@/features/project";
import { PageHeader } from "@/components/layout";
import { ContextMenu, EntityList, Select, Tabs, Textbox } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import { LIST_SORTS, isListSort, sortList, type ListSort } from "@/utils/listSort";

const ALL_SERVICES = "all";
const PROCESSES_TAB = "processes";
const CRON_JOBS_TAB = "cron-jobs";

// The tab lives in the URL, so a link can open the jobs directly.
function useProcessesTab() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const tab = searchParams.get("tab") === CRON_JOBS_TAB ? CRON_JOBS_TAB : PROCESSES_TAB;

  const navigate = (next: string) => {
    router.replace(next === CRON_JOBS_TAB ? `${pathname}?tab=${CRON_JOBS_TAB}` : pathname, { scroll: false });
  };

  return { tab, navigate };
}

export default function ProcessesPage() {
  const t = useT("pages");
  const tCommon = useT("common");
  const projectId = useProjectId();
  const { tab, navigate } = useProcessesTab();
  const { data: processes = [], isLoading, isError } = useProjectProcesses(projectId);
  const { data: services = [] } = useServices(projectId);
  const { data: cronJobs = [] } = useCronJobs(projectId);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingProcess, setEditingProcess] = useState<ProcessResponse | null>(null);
  const [deletingProcess, setDeletingProcess] = useState<ProcessResponse | null>(null);
  const [cronJobEditing, setCronJobEditing] = useState<CronJobEditing>(null);
  const [search, setSearch] = useState("");
  const [serviceFilter, setServiceFilter] = useState(ALL_SERVICES);
  const [sort, setSort] = useState<ListSort>("name");


  const ownerLabel = (process: ProcessResponse) => services.find((s) => s.id === process.serviceId)?.name ?? process.serviceId;

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const matching = processes.filter(
      (process) =>
        (serviceFilter === ALL_SERVICES || ownerKey(ownerOf(process)) === serviceFilter) &&
        (!query ||
          process.name.toLowerCase().includes(query) ||
          process.description.toLowerCase().includes(query)),
    );
    return sortList(matching, sort);
  }, [processes, search, serviceFilter, sort]);


  return (
    <div className={styles.container}>
      {isCreateModalOpen && (
        <ProcessModal
          projectId={projectId}
          onClose={() => setIsCreateModalOpen(false)}
        />
      )}
      {editingProcess && (
        <ProcessModal
          projectId={projectId}
          process={editingProcess}
          onClose={() => setEditingProcess(null)}
        />
      )}
      {deletingProcess && (
        <DeleteProcessDialog
          projectId={projectId}
          process={deletingProcess}
          owner={ownerOf(deletingProcess)}
          onClose={() => setDeletingProcess(null)}
        />
      )}

      <PageHeader
        title={t("processes.title")}
        subtitle={t("processes.subtitle")}
        actions={
          tab === CRON_JOBS_TAB ? (
            <button onClick={() => setCronJobEditing({})} className="cta-button medium-button">
              <Plus size={16} />
              {t("processes.createCronJob")}
            </button>
          ) : (
            <button onClick={() => setIsCreateModalOpen(true)} className="cta-button medium-button">
              <Plus size={16} />
              {t("processes.create")}
            </button>
          )
        }
      />

      <Tabs value={tab} onValueChange={navigate}>
        <Tabs.List label={t("processes.tabsLabel")} variant="underline" className={styles.tabs}>
          <Tabs.Tab value={PROCESSES_TAB}>
            {t("processes.title")}
            <Tabs.Count>{processes.length}</Tabs.Count>
          </Tabs.Tab>
          <Tabs.Tab value={CRON_JOBS_TAB}>
            {t("processes.cronJobs")}
            <Tabs.Count>{cronJobs.length}</Tabs.Count>
          </Tabs.Tab>
        </Tabs.List>

        <Tabs.Panel value={CRON_JOBS_TAB} className={styles.panel}>
          <CronJobsTab projectId={projectId} editing={cronJobEditing} onEditingChange={setCronJobEditing} />
        </Tabs.Panel>

        <Tabs.Panel value={PROCESSES_TAB} className={styles.panel}>
          <div className={styles.filtersSection}>
            <Textbox.SearchField
              className={styles.searchWrapper}
              placeholder={t("processes.search")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />
            <Select.Input
              ariaLabel={t("processes.serviceLabel")}
              className={styles.serviceFilter}
              value={serviceFilter}
              onValueChange={setServiceFilter}
              options={[
                { value: ALL_SERVICES, label: t("processes.allServices") },
                ...services.map((service) => ({ value: ownerKey({ serviceId: service.id }), label: service.name })),
              ]}>
              <Select.Search placeholder={t("endpoints.searchServices")} />
              <Select.Options emptyText={tCommon("noMatches")} />
            </Select.Input>
            <Select.Input
              ariaLabel={t("processes.sortLabel")}
              className={styles.sortSelect}
              value={sort}
              onValueChange={(value) => {
                if (isListSort(value)) setSort(value);
              }}
              options={LIST_SORTS}
            />
          </div>

          {isLoading && <Textbox.Helper>{tCommon("loading")}</Textbox.Helper>}
          {isError && <Textbox.Error>{errorText("ERR_CLIENT_PROCESSES_LOAD_FAILED")}</Textbox.Error>}
          {!isLoading && !isError && processes.length === 0 && (
            <Textbox.Helper>{t("processes.empty")}</Textbox.Helper>
          )}
          {processes.length > 0 && filtered.length === 0 && (
            <Textbox.Helper>{t("processes.noMatch")}</Textbox.Helper>
          )}

          {filtered.length > 0 && (
            <EntityList>
              {filtered.map((process) => (
                <EntityList.Row key={process.id} onClick={() => setEditingProcess(process)}>
                  <EntityList.Info>
                    <EntityList.Title>
                      <EntityList.Name>{process.name}</EntityList.Name>
                      <EntityList.Badge>
                        <Cog size={12} /> {ownerLabel(process)}
                      </EntityList.Badge>
                    </EntityList.Title>
                    {process.description && <EntityList.Description>{process.description}</EntityList.Description>}
                  </EntityList.Info>
                  <EntityList.Actions>
                    <ContextMenu>
                      <ContextMenu.Trigger trigger="click" align="end">
                        <EntityList.MenuButton label={tCommon("options")} />
                      </ContextMenu.Trigger>
                      <ContextMenu.Content>
                        <ContextMenu.Item icon={<Pencil size={14} />} onClick={() => setEditingProcess(process)}>
                          {tCommon("action.edit")}
                        </ContextMenu.Item>
                        <ContextMenu.Separator />
                        <ContextMenu.DestructiveItem icon={<Trash2 size={14} />} onClick={() => setDeletingProcess(process)}>
                          {t("processes.delete")}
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
