"use client";

import { useState } from "react";
import { ConfirmDialog, ReferencesPanel, TypeToConfirm } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useCronJobCanDelete, useCronJobMutations } from "../../hooks";

type Props = {
  projectId: string;
  cronJob: { id: string; name: string };
  onClose: () => void;
  onDeleted?: () => void;
};

export default function DeleteCronJobDialog({ projectId, cronJob, onClose, onDeleted }: Props) {
  const t = useT("pages");
  const tCommon = useT("common");
  const { remove, removeWithContents } = useCronJobMutations(projectId);
  const { data: canDelete, isLoading } = useCronJobCanDelete(projectId, cronJob.id, true);
  const [typedName, setTypedName] = useState("");
  // A workflow still draws it: a plain delete is refused, so the dialog offers to take those elements out of the workflows.
  const cascade = canDelete?.canDelete === false;
  const mutation = cascade ? removeWithContents : remove;
  const plan = canDelete?.planHash;

  const confirm = async () => {
    try {
      if (cascade) {
        if (!plan) return;
        await removeWithContents.mutateAsync({ id: cronJob.id, plan });
      } else {
        await remove.mutateAsync(cronJob.id);
      }
      toast.success(translate("pages", "processes.cronJobDeleted", { name: cronJob.name }));
      onClose();
      onDeleted?.();
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_CRON_JOB_DELETE_FAILED"));
    }
  };

  return (
    <ConfirmDialog
      title={t("processes.deleteCronJobTitle", { name: cronJob.name })}
      message={cascade ? t("processes.cronJobCascadeMessage", { name: cronJob.name }) : t("processes.deleteCronJobMessage")}
      confirmLabel={mutation.isPending ? tCommon("action.deleting") : cascade ? t("processes.cronJobCascade") : tCommon("action.delete")}
      isBusy={mutation.isPending}
      confirmDisabled={cascade && (typedName !== cronJob.name || !plan)}
      onCancel={onClose}
      onConfirm={confirm}>
      <ReferencesPanel result={canDelete} isLoading={isLoading} />
      {cascade && <TypeToConfirm name={cronJob.name} value={typedName} onChange={setTypedName} />}
    </ConfirmDialog>
  );
}
