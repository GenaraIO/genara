"use client";

import { useState } from "react";
import { Boxes, Pencil, Plus, Server, Trash2 } from "lucide-react";
import { useProjectId } from "@/features/project";
import { useServices } from "@/features/service";
import { useWorkloadMutations, useWorkloads, WorkloadModal, type WorkloadResponse } from "@/features/workload";
import { PageHeader } from "@/components/layout";
import { ConfirmDialog, ContextMenu, EntityList, Textbox } from "@/components/ui";
import { errorText, translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import styles from "./page.module.scss";

/** Services grouped into the apps they run in; a service in no workload runs on its own. */
export default function WorkloadsPage() {
  const t = useT("workload");
  const tCommon = useT("common");
  const projectId = useProjectId();
  const { data: workloads = [], isLoading, isError } = useWorkloads(projectId);
  const { data: services = [] } = useServices(projectId);
  const { remove } = useWorkloadMutations(projectId);
  const [editing, setEditing] = useState<WorkloadResponse | "new" | null>(null);
  const [deleting, setDeleting] = useState<WorkloadResponse | null>(null);
  const nameOf = (id: string) => services.find((service) => service.id === id)?.name ?? id;
  const grouped = new Set(workloads.flatMap((workload) => workload.serviceIds));
  const alone = services.filter((service) => !grouped.has(service.id));

  const confirmDelete = async () => {
    if (!deleting) return;
    try {
      await remove.mutateAsync(deleting.id);
      toast.success(translate("workload", "toast.deleted", { name: deleting.name }));
      setDeleting(null);
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_WORKLOAD_SAVE_FAILED"));
    }
  };

  return (
    <div className={styles.container}>
      {editing && <WorkloadModal projectId={projectId} workload={editing === "new" ? undefined : editing} workloads={workloads} onClose={() => setEditing(null)} />}
      {deleting && (
        <ConfirmDialog
          title={t("delete.title", { name: deleting.name })}
          message={t("delete.message")}
          confirmLabel={remove.isPending ? tCommon("action.deleting") : tCommon("action.delete")}
          isBusy={remove.isPending}
          onCancel={() => setDeleting(null)}
          onConfirm={confirmDelete}
        />
      )}
      <PageHeader
        title={t("title")}
        subtitle={t("subtitle")}
        actions={
          <button className="cta-button medium-button" onClick={() => setEditing("new")}>
            <Plus size={16} /> {t("new")}
          </button>
        }
      />
      {isLoading && <Textbox.Helper>{tCommon("loading")}</Textbox.Helper>}
      {isError && <Textbox.Error>{errorText("ERR_CLIENT_WORKLOADS_LOAD_FAILED")}</Textbox.Error>}
      {!isLoading && !isError && workloads.length === 0 && <Textbox.Helper>{t("empty")}</Textbox.Helper>}
      {workloads.length > 0 && (
        <EntityList>
          {workloads.map((workload) => (
            <EntityList.Row key={workload.id} onClick={() => setEditing(workload)}>
              <EntityList.Info>
                <EntityList.Title>
                  <EntityList.Icon>
                    <Boxes size={16} />
                  </EntityList.Icon>
                  <EntityList.Name>{workload.name}</EntityList.Name>
                  <EntityList.Badge>{t("services", { count: workload.serviceIds.length })}</EntityList.Badge>
                </EntityList.Title>
                <EntityList.Description>{workload.serviceIds.map(nameOf).join(", ")}</EntityList.Description>
                {workload.description && <EntityList.Description>{workload.description}</EntityList.Description>}
              </EntityList.Info>
              <EntityList.Actions>
                <ContextMenu>
                  <ContextMenu.Trigger trigger="click" align="end">
                    <EntityList.MenuButton label={`${tCommon("options")} ${workload.name}`} />
                  </ContextMenu.Trigger>
                  <ContextMenu.Content>
                    <ContextMenu.Item icon={<Pencil size={14} />} onClick={() => setEditing(workload)}>
                      {tCommon("action.edit")}
                    </ContextMenu.Item>
                    <ContextMenu.Separator />
                    <ContextMenu.DestructiveItem icon={<Trash2 size={14} />} onClick={() => setDeleting(workload)}>
                      {tCommon("action.delete")}
                    </ContextMenu.DestructiveItem>
                  </ContextMenu.Content>
                </ContextMenu>
              </EntityList.Actions>
            </EntityList.Row>
          ))}
        </EntityList>
      )}
      {alone.length > 0 && (
        <section style={{ marginTop: 24 }}>
          <Textbox.Helper>{t("alone", { count: alone.length })}</Textbox.Helper>
          <EntityList>
            {alone.map((service) => (
              <EntityList.Row key={service.id}>
                <EntityList.Info>
                  <EntityList.Title>
                    <EntityList.Icon>
                      <Server size={16} />
                    </EntityList.Icon>
                    <EntityList.Name>{service.name}</EntityList.Name>
                  </EntityList.Title>
                </EntityList.Info>
              </EntityList.Row>
            ))}
          </EntityList>
        </section>
      )}
    </div>
  );
}
