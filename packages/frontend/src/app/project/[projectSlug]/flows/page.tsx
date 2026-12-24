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
  matchesFlowSearch,
  DeleteFlowDialog,
  useFlows,
  flowServices,
  FlowModal,
  type FlowResponse,
} from "@/features/flow";
import { PageHeader } from "@/components/layout";
import { ContextMenu, ErrorState, LoadingScreen, Select, Textbox } from "@/components/ui";
import { errorText, useT } from "@/i18n";
import { useAppRouter } from "@/utils/router";
import { ROUTES } from "@/utils/routes";
import styles from "./page.module.scss";

export default function FlowsPage() {
  const t = useT("pages");
  const tCommon = useT("common");
  const tUi = useT("ui");
  const { projectSlug } = useParams<{ projectSlug: string }>();
  const router = useAppRouter();
  const nextRouter = useRouter();
  const searchParams = useSearchParams();
  const projectId = useProjectId();
  const { ref } = useProjectAddress(projectSlug);
  const { data: flows = [], isPending, error } = useFlows(projectId);

  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [editing, setEditing] = useState<FlowResponse | null>(null);
  const [deleting, setDeleting] = useState<FlowResponse | null>(null);
  const [search, setSearch] = useState("");
  const [selectedServices, setSelectedServices] = useState<string[]>([]);

  // Links from before the list existed carried the flow as ?flow=<id>.
  const legacyId = searchParams.get("flow");
  useEffect(() => {
    if (legacyId) nextRouter.replace(ROUTES.projectFlow(ref, legacyId));
  }, [legacyId, nextRouter, ref]);

  const servicesById = useMemo(
    () => new Map(flows.map((flow) => [flow.id, flowServices(flow)])),
    [flows],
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
        title={t("flows.title")}
        description={errorText("ERR_CLIENT_FLOW_LOAD_FAILED")}
        tone="danger"
      />
    );
  }

  const filtered = flows.filter((flow) => {
    const services = servicesById.get(flow.id) ?? [];
    return (
      matchesFlowSearch(flow, search) &&
      (selectedServices.length === 0 || selectedServices.some((s) => services.includes(s)))
    );
  });

  const hasActiveFilters = search !== "" || selectedServices.length > 0;
  const hiddenCount = flows.length - filtered.length;

  const clearFilters = () => {
    setSearch("");
    setSelectedServices([]);
  };

  return (
    <div className={styles.container}>
      <PageHeader
        title={t("flows.title")}
        subtitle={
          flows.length > 0
            ? t("flows.subtitleCount", { shown: filtered.length, total: flows.length })
            : t("flows.subtitle")
        }
        actions={
          <button className="cta-button medium-button" onClick={() => setIsCreateOpen(true)}>
            <Plus size={16} /> {t("flows.new")}
          </button>
        }
      />

      {flows.length === 0 ? (
        <ErrorState
          icon={<GitBranch size={22} />}
          title={t("flows.emptyTitle")}
          description={t("flows.emptyText")}>
          <button className="cta-button medium-button" onClick={() => setIsCreateOpen(true)}>
            <Plus size={14} /> {t("flows.create")}
          </button>
        </ErrorState>
      ) : (
        <>
          <div className={styles.filtersSection}>
            <Textbox.SearchField
              className={styles.searchWrapper}
              placeholder={t("flows.search")}
              aria-label={t("flows.searchLabel")}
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
            {filtered.map((flow) => {
              const services = servicesById.get(flow.id) ?? [];
              const steps = flow.nodes.length;
              return (
                <div
                  key={flow.id}
                  className={styles.row}
                  onClick={() => router.toProjectFlow(ref, flow.name)}>
                  <div className={styles.rowInfo}>
                    <span className={styles.rowName}>{flow.name}</span>
                    {flow.description && (
                      <p className={styles.rowDescription}>{flow.description}</p>
                    )}
                  </div>

                  <div className={styles.rowMeta}>
                    <span className={styles.metaItem}>
                      <Layers size={15} />
                      {t("flows.steps", { count: steps })}
                    </span>
                    <span className={styles.metaItem} title={services.join(", ")}>
                      <Server size={15} />
                      {t("flows.services", { count: services.length })}
                    </span>

                    <div className={styles.rowActions} onClick={(e) => e.stopPropagation()}>
                      <ContextMenu>
                        <ContextMenu.Trigger trigger="click" align="end">
                          <button className={styles.menuButton} aria-label={t("flows.options", { name: flow.name })}>
                            <MoreHorizontal size={16} />
                          </button>
                        </ContextMenu.Trigger>
                        <ContextMenu.Content>
                          <ContextMenu.Item
                            icon={<ExternalLink size={14} />}
                            onClick={() => router.toProjectFlow(ref, flow.name)}>
                            {t("flows.open")}
                          </ContextMenu.Item>
                          <ContextMenu.Item icon={<Pencil size={14} />} onClick={() => setEditing(flow)}>
                            {t("flows.editDetails")}
                          </ContextMenu.Item>
                          <ContextMenu.Separator />
                          <ContextMenu.DestructiveItem
                            icon={<Trash2 size={14} />}
                            onClick={() => setDeleting(flow)}>
                            {t("flows.delete")}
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
                <p>{t("flows.notFound")}</p>
              </div>
            )}
          </div>
        </>
      )}

      {isCreateOpen ? (
        <FlowModal
          projectId={projectId}
          onClose={() => setIsCreateOpen(false)}
          onSaved={(flow) => router.toProjectFlow(ref, flow.name)}
        />
      ) : null}
      {editing ? (
        <FlowModal projectId={projectId} flow={editing} onClose={() => setEditing(null)} />
      ) : null}
      {deleting ? (
        <DeleteFlowDialog projectId={projectId} flow={deleting} onClose={() => setDeleting(null)} />
      ) : null}
    </div>
  );
}
