"use client";

import { ConfirmDialog } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useWorkloadMutations } from "../hooks";

type Props = { projectId: string; workload: { id: string; name: string }; onClose: () => void; onDeleted?: () => void };

/** Its services stay: each of them runs on its own again. */
export default function DeleteWorkloadDialog({ projectId, workload, onClose, onDeleted }: Props) {
  const t = useT("workload");
  const tCommon = useT("common");
  const { remove } = useWorkloadMutations(projectId);

  const confirm = async () => {
    try {
      await remove.mutateAsync(workload.id);
      toast.success(translate("workload", "toast.deleted", { name: workload.name }));
      onClose();
      onDeleted?.();
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_WORKLOAD_SAVE_FAILED"));
    }
  };

  return (
    <ConfirmDialog
      title={t("delete.title", { name: workload.name })}
      message={t("delete.message")}
      confirmLabel={remove.isPending ? tCommon("action.deleting") : tCommon("action.delete")}
      isBusy={remove.isPending}
      onCancel={onClose}
      onConfirm={confirm}
    />
  );
}
