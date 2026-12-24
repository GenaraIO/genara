"use client";

import { useState } from "react";
import { ConfirmDialog, ReferencesPanel, TypeToConfirm } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useFunctionCanDelete, useFunctionMutations } from "../../hooks";

type Props = {
  projectId: string;
  fn: { id: string; name: string };
  onClose: () => void;
  onDeleted?: () => void;
};

export default function DeleteFunctionDialog({ projectId, fn, onClose, onDeleted }: Props) {
  const t = useT("pages");
  const tCommon = useT("common");
  const { remove, removeWithContents } = useFunctionMutations(projectId);
  const { data: canDelete, isLoading } = useFunctionCanDelete(projectId, fn.id, true);
  const [typedName, setTypedName] = useState("");
  // Connections still lead to or from it: a plain delete is refused, so the dialog offers to take them along.
  const cascade = canDelete?.canDelete === false;
  const mutation = cascade ? removeWithContents : remove;
  const plan = canDelete?.planHash;

  const confirm = async () => {
    try {
      if (cascade) {
        if (!plan) return;
        await removeWithContents.mutateAsync({ id: fn.id, plan });
      } else {
        await remove.mutateAsync(fn.id);
      }
      toast.success(translate("pages", "functions.deleted", { name: fn.name }));
      onClose();
      onDeleted?.();
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_FUNCTION_DELETE_FAILED"));
    }
  };

  return (
    <ConfirmDialog
      title={t("functions.deleteTitle", { name: fn.name })}
      message={cascade ? t("functions.cascadeMessage", { name: fn.name }) : t("functions.deleteMessage")}
      confirmLabel={mutation.isPending ? tCommon("action.deleting") : cascade ? t("functions.cascade") : tCommon("action.delete")}
      isBusy={mutation.isPending}
      confirmDisabled={cascade && (typedName !== fn.name || !plan)}
      onCancel={onClose}
      onConfirm={confirm}>
      <ReferencesPanel result={canDelete} isLoading={isLoading} />
      {cascade && <TypeToConfirm name={fn.name} value={typedName} onChange={setTypedName} />}
    </ConfirmDialog>
  );
}
