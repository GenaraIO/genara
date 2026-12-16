"use client";

import { ConfirmDialog } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useWorkflowMutations } from "../../hooks";

type Props = {
  projectId: string;
  workflow: { id: string; name: string };
  onClose: () => void;
  onDeleted?: () => void;
};

export default function DeleteWorkflowDialog({ projectId, workflow, onClose, onDeleted }: Props) {
  const t = useT("pages");
  const tCommon = useT("common");
  const { remove } = useWorkflowMutations(projectId);

  const confirm = async () => {
    try {
      await remove.mutateAsync(workflow.id);
      toast.success(translate("pages", "workflows.deleted", { name: workflow.name }));
      onClose();
      onDeleted?.();
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_WORKFLOW_DELETE_FAILED"));
    }
  };

  return (
    <ConfirmDialog
      title={t("workflows.delete")}
      message={t("workflows.deleteMessage", { name: workflow.name })}
      confirmLabel={tCommon("action.delete")}
      isBusy={remove.isPending}
      onCancel={onClose}
      onConfirm={confirm}
    />
  );
}
