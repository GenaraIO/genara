"use client";

import { ConfirmDialog } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useFlowMutations } from "../../hooks";

type Props = {
  projectId: string;
  flow: { id: string; name: string };
  onClose: () => void;
  onDeleted?: () => void;
};

/** The flow goes; the connections it draws stay, so no access is taken away. */
export default function DeleteFlowDialog({ projectId, flow, onClose, onDeleted }: Props) {
  const t = useT("pages");
  const tCommon = useT("common");
  const { remove } = useFlowMutations(projectId);

  const confirm = async () => {
    try {
      await remove.mutateAsync(flow.id);
      toast.success(translate("pages", "flows.deleted", { name: flow.name }));
      onClose();
      onDeleted?.();
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_FLOW_DELETE_FAILED"));
    }
  };

  return (
    <ConfirmDialog
      title={t("flows.delete")}
      message={t("flows.deleteMessage", { name: flow.name })}
      confirmLabel={tCommon("action.delete")}
      isBusy={remove.isPending}
      onCancel={onClose}
      onConfirm={confirm}
    />
  );
}
