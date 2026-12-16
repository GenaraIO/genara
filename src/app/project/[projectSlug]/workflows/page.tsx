"use client";

import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import {
  ChevronRight,
  ExternalLink,
  GitBranch,
  Layers,
  MoreHorizontal,
  Pencil,
  Plus,
  Server,
  Trash2,
  X,
} from "lucide-react";
import { useProjectAddress, useProjectId } from "@/features/project";
import {
  matchesWorkflowSearch,
  DeleteWorkflowDialog,
  useWorkflows,
  workflowServices,
  WorkflowModal,
  type WorkflowResponse,
} from "@/features/workflow";
import { PageHeader } from "@/components/layout";
import { ContextMenu, ErrorState, LoadingScreen, Select, Textbox } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import { useAppRouter } from "@/utils/router";
import { ROUTES } from "@/utils/routes";
import styles from "./page.module.scss";

export default function WorkflowsPage() {
  const t = useT("pages");
  const tCommon = useT("common");
  const tUi = useT("ui");
  const { projectSlug } = useParams<{ projectSlug: string }>();
  const router = useAppRouter();
  const nextRouter = useRouter();
  const searchParams = useSearchParams();
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  const { data: workflows = [], isPending, error } = useWorkflows(projectId);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editing, setEditing] = useState<WorkflowResponse | null>(null);
  const [deleting, setDeleting] = useState<WorkflowResponse | null>(null);
  const [search, setSearch] = useState("");
  const [selectedServices, setSelectedServices] = useState<string[]>([]);

  // Links from before the list existed carried the workflow as ?workflow=<id>.
  const legacyId = searchParams.get("workflow");
  useEffect(() => {
    if (legacyId) nextRouter.replace(ROUTES.projectWorkflow(ref, legacyId));
  }, [legacyId, nextRouter, ref]);

  const servicesById = useMemo(
    () => new Map(workflows.map((workflow) => [workflow.id, workflowServices(workflow)])),
    [workflows],
  );
  const allServices = useMemo(
    () => [...new Set([...servicesById.values()].flat())].sort((a, b) => a.localeCompare(b)),
    [servicesById],
  );

  if (isPending) return <LoadingScreen />;

  if (error) {
    return (
      <ErrorState
        icon={<GitBranch size={22} />}
        title={t("workflows.title")}
        description={errorText("ERR_CLIENT_WORKFLOW_LOAD_FAILED")}
        tone="danger"
      />
    );
  }

  const filtered = workflows.filter((workflow) => {
    const services = servicesById.get(workflow.id) ?? [];
    return (
      matchesWorkflowSearch(workflow, search) &&
      (selectedServices.length === 0 || selectedServices.some((s) => services.includes(s)))
    );
  });

  const hasActiveFilters = search !== "" || selectedServices.length > 0;
  const hiddenCount = workflows.length - filtered.length;

  const clearFilters = () => {
    setSearch("");
    setSelectedServices([]);
  };

  return (
    <div className={styles.container}>
      <PageHeader
        title={t("workflows.title")}
        subtitle={
          workflows.length > 0
            ? t("workflows.subtitleCount", { shown: filtered.length, total: workflows.length })
            : t("workflows.subtitle")
        }
        actions={
          <button className="cta-button medium-button" onClick={() => setIsCreateOpen(true)}>
            <Plus size={16} /> {t("workflows.new")}
          </button>
        }
      />

      {workflows.length === 0 ? (
        <ErrorState
          icon={<GitBranch size={22} />}
          title={t("workflows.emptyTitle")}
          description={t("workflows.emptyText")}>
          <button className="cta-button medium-button" onClick={() => setIsCreateOpen(true)}>
            <Plus size={14} /> {t("workflows.create")}
          </button>
        </ErrorState>
      ) : (
        <>
          <div className={styles.filtersSection}>
            <Textbox.SearchField
              className={styles.searchWrapper}
              placeholder={t("workflows.search")}
              aria-label={t("workflows.searchLabel")}
              value={search}
              onChange={(e) => setSearch(e.target.value)}
            />

            <Select.Input
              ariaLabel={t("endpoints.service")}
              prefix={t("endpoints.service")}
              placeholder={tCommon("filterAll")}
              className={styles.filterSelect}
              values={selectedServices}
              onValuesChange={setSelectedServices}
              options={allServices.map((service) => ({ value: service, label: service }))}>
              <Select.Search placeholder={t("endpoints.searchServices")} />
              <Select.Options />
              {selectedServices.length > 0 && (
                <Select.Footer onSelect={() => setSelectedServices([])}>{tUi("select.clear")}</Select.Footer>
              )}
            </Select.Input>

            {hasActiveFilters && (
              <button onClick={clearFilters} className={styles.clearButton}>
                <X size={13} />
                {tCommon("clearFilters")}
                {hiddenCount > 0 && (
                  <span className={styles.hiddenCount}>{tCommon("hidden", { count: hiddenCount })}</span>
                )}
              </button>
            )}
          </div>

          <div className={styles.list}>
            {filtered.map((workflow) => {
              const services = servicesById.get(workflow.id) ?? [];
              const steps = workflow.elements.length;
              return (
                <div
                  key={workflow.id}
                  className={styles.row}
                  onClick={() => router.toProjectWorkflow(ref, workflow.name)}>
                  <div className={styles.rowInfo}>
                    <span className={styles.rowName}>{workflow.name}</span>
                    {workflow.description && (
                      <p className={styles.rowDescription}>{workflow.description}</p>
                    )}
                  </div>

                  <div className={styles.rowMeta}>
                    <span className={styles.metaItem}>
                      <Layers size={15} />
                      {t("workflows.steps", { count: steps })}
                    </span>
                    <span className={styles.metaItem} title={services.join(", ")}>
                      <Server size={15} />
                      {t("workflows.services", { count: services.length })}
                    </span>

                    <div className={styles.rowActions} onClick={(e) => e.stopPropagation()}>
                      <ContextMenu>
                        <ContextMenu.Trigger trigger="click" align="end">
                          <button className={styles.menuButton} aria-label={t("workflows.options", { name: workflow.name })}>
                            <MoreHorizontal size={16} />
                          </button>
                        </ContextMenu.Trigger>
                        <ContextMenu.Content>
                          <ContextMenu.Item
                            icon={<ExternalLink size={14} />}
                            onClick={() => router.toProjectWorkflow(ref, workflow.name)}>
                            {t("workflows.open")}
                          </ContextMenu.Item>
                          <ContextMenu.Item icon={<Pencil size={14} />} onClick={() => setEditing(workflow)}>
                            {t("workflows.editDetails")}
                          </ContextMenu.Item>
                          <ContextMenu.Separator />
                          <ContextMenu.DestructiveItem
                            icon={<Trash2 size={14} />}
                            onClick={() => setDeleting(workflow)}>
                            {t("workflows.delete")}
                          </ContextMenu.DestructiveItem>
                        </ContextMenu.Content>
                      </ContextMenu>
                    </div>

                    <ChevronRight size={18} className={styles.rowChevron} />
                  </div>
                </div>
              );
            })}

            {filtered.length === 0 && (
              <div className={styles.emptyState}>
                <p>{t("workflows.notFound")}</p>
              </div>
            )}
          </div>
        </>
      )}

      {isCreateOpen ? (
        <WorkflowModal
          projectId={projectId}
          onClose={() => setIsCreateOpen(false)}
          onSaved={(workflow) => router.toProjectWorkflow(ref, workflow.name)}
        />
      ) : null}
      {editing ? (
        <WorkflowModal projectId={projectId} workflow={editing} onClose={() => setEditing(null)} />
      ) : null}
      {deleting ? (
        <DeleteWorkflowDialog projectId={projectId} workflow={deleting} onClose={() => setDeleting(null)} />
      ) : null}
    </div>
  );
}
