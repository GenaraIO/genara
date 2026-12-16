"use client";

import { ConfirmDialog } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useExternalToolMutations } from "../../hooks";

type Props = {
  projectId: string;
  tool: { id: string; name: string };
  onClose: () => void;
  onDeleted?: () => void;
};

export default function DeleteToolDialog({ projectId, tool, onClose, onDeleted }: Props) {
  const t = useT("pages");
  const tCommon = useT("common");
  const { remove } = useExternalToolMutations(projectId);

  const confirm = async () => {
    try {
      await remove.mutateAsync(tool.id);
      toast.success(translate("pages", "tools.deleted", { name: tool.name }));
      onClose();
      onDeleted?.();
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_EXTERNAL_TOOL_DELETE_FAILED"));
    }
  };

  return (
    <ConfirmDialog
      title={t("tools.deleteTitle", { name: tool.name })}
      message={t("tools.deleteMessage")}
      confirmLabel={remove.isPending ? tCommon("action.deleting") : tCommon("action.delete")}
      isBusy={remove.isPending}
      onCancel={onClose}
      onConfirm={confirm}
    />
  );
}
