"use client";

import { useState } from "react";
import { ConfirmDialog, ReferencesPanel, TypeToConfirm } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useProcessCanDelete, useProcessMutations } from "../../hooks";
import type { ProcessOwner } from "../../types";

type Props = {
  projectId: string;
  process: { id: string; name: string };
  owner: ProcessOwner;
  onClose: () => void;
  onDeleted?: () => void;
};

export default function DeleteProcessDialog({ projectId, process, owner, onClose, onDeleted }: Props) {
  const t = useT("pages");
  const tCommon = useT("common");
  const { remove, removeWithContents } = useProcessMutations(projectId);
  const { data: canDelete, isLoading } = useProcessCanDelete(projectId, owner, process.id, true);
  const [typedName, setTypedName] = useState("");
  // A workflow still draws it: a plain delete is refused, so the dialog offers to take those elements out of the workflows.
  const cascade = canDelete?.canDelete === false;
  const mutation = cascade ? removeWithContents : remove;
  const plan = canDelete?.planHash;

  const confirm = async () => {
    try {
      if (cascade) {
        if (!plan) return;
        await removeWithContents.mutateAsync({ owner, id: process.id, plan });
      } else {
        await remove.mutateAsync({ owner, id: process.id });
      }
      toast.success(translate("pages", "processes.deleted", { name: process.name }));
      onClose();
      onDeleted?.();
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_PROCESS_DELETE_FAILED"));
    }
  };

  return (
    <ConfirmDialog
      title={t("processes.deleteTitle", { name: process.name })}
      message={cascade ? t("processes.cascadeMessage", { name: process.name }) : t("processes.deleteMessage")}
      confirmLabel={mutation.isPending ? tCommon("action.deleting") : cascade ? t("processes.cascade") : tCommon("action.delete")}
      isBusy={mutation.isPending}
      confirmDisabled={cascade && (typedName !== process.name || !plan)}
      onCancel={onClose}
      onConfirm={confirm}>
      <ReferencesPanel result={canDelete} isLoading={isLoading} />
      {cascade && <TypeToConfirm name={process.name} value={typedName} onChange={setTypedName} />}
    </ConfirmDialog>
  );
}
