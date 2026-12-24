"use client";

import { useMemo, useState } from "react";
import { Clock, Pencil, Trash2 } from "lucide-react";
import CronJobModal from "../CronJobModal";
import { useCronJobs, useProjectFunctions } from "../../hooks";
import DeleteCronJobDialog from "../DeleteCronJobDialog/DeleteCronJobDialog";
import { groupStartedFunctions } from "../../startedFunctions";
import type { CronJobResponse } from "../../types";
import { useConnections } from "@/features/connection/hooks";
import { ContextMenu, EntityList, Textbox } from "@/components/ui";
import { errorText, useT } from "@/i18n";

export type CronJobEditing = { cronJob?: CronJobResponse } | null;

type CronJobsTabProps = {
  projectId: string;
  editing: CronJobEditing;
  onEditingChange: (editing: CronJobEditing) => void;
};

export default function CronJobsTab({ projectId, editing, onEditingChange }: CronJobsTabProps) {
  const t = useT("pages");
  const tCommon = useT("common");
  const { data: cronJobs = [], isLoading, isError } = useCronJobs(projectId);
  const { data: functions = [] } = useProjectFunctions(projectId);
  const { data: connections = [] } = useConnections(projectId);
  const [deleting, setDeleting] = useState<CronJobResponse | null>(null);

  const sorted = useMemo(() => [...cronJobs].sort((a, b) => a.name.localeCompare(b.name)), [cronJobs]);
  const started = useMemo(() => {
    const known = new Map(functions.map((fn) => [fn.id, fn.name]));
    const byCronJob = groupStartedFunctions(connections);
    return new Map(
      sorted.map((cronJob) => [cronJob.id, [...(byCronJob.get(cronJob.id) ?? [])].flatMap((id) => (known.has(id) ? [known.get(id)!] : [])).sort((a, b) => a.localeCompare(b))]),
    );
  }, [sorted, functions, connections]);


  return (
    <div>
      {editing && (
        <CronJobModal
          projectId={projectId}
          cronJob={editing.cronJob}
          onClose={() => onEditingChange(null)}
        />
      )}
      {deleting && <DeleteCronJobDialog projectId={projectId} cronJob={deleting} onClose={() => setDeleting(null)} />}

      {isLoading && <Textbox.Helper>{tCommon("loading")}</Textbox.Helper>}
      {isError && <Textbox.Error>{errorText("ERR_CLIENT_CRON_JOBS_LOAD_FAILED")}</Textbox.Error>}
      {!isLoading && !isError && sorted.length === 0 && <Textbox.Helper>{t("functions.cronJobsEmpty")}</Textbox.Helper>}

      {sorted.length > 0 && (
        <EntityList>
          {sorted.map((cronJob) => (
            <EntityList.Row key={cronJob.id} onClick={() => onEditingChange({ cronJob })}>
              <EntityList.Info>
                <EntityList.Title>
                  <EntityList.Icon>
                    <Clock size={16} />
                  </EntityList.Icon>
                  <EntityList.Name>{cronJob.name}</EntityList.Name>
                  <EntityList.Badge>
                    {cronJob.schedule} · {cronJob.timezone}
                  </EntityList.Badge>
                  <EntityList.Badge>{t("functions.cronJobFunctions", { count: started.get(cronJob.id)?.length ?? 0 })}</EntityList.Badge>
                </EntityList.Title>
                {cronJob.description && <EntityList.Description>{cronJob.description}</EntityList.Description>}
                {(started.get(cronJob.id)?.length ?? 0) > 0 && <EntityList.Description>{started.get(cronJob.id)!.join(", ")}</EntityList.Description>}
              </EntityList.Info>
              <EntityList.Actions>
                <ContextMenu>
                  <ContextMenu.Trigger trigger="click" align="end">
                    <EntityList.MenuButton label={`${tCommon("options")} ${cronJob.name}`} />
                  </ContextMenu.Trigger>
                  <ContextMenu.Content>
                    <ContextMenu.Item icon={<Pencil size={14} />} onClick={() => onEditingChange({ cronJob })}>
                      {t("functions.editCronJob")}
                    </ContextMenu.Item>
                    <ContextMenu.Separator />
                    <ContextMenu.DestructiveItem icon={<Trash2 size={14} />} onClick={() => setDeleting(cronJob)}>
                      {t("functions.deleteCronJob")}
                    </ContextMenu.DestructiveItem>
                  </ContextMenu.Content>
                </ContextMenu>
              </EntityList.Actions>
            </EntityList.Row>
          ))}
        </EntityList>
      )}
    </div>
  );
}
