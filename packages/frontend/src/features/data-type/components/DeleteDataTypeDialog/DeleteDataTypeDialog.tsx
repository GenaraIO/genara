"use client";

import { useState } from "react";
import { ConfirmDialog, ReferencesPanel, TypeToConfirm } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useDataTypeCanDelete, useDataTypeMutations } from "../../hooks";

type Props = {
  projectId: string;
  dataType: { id: string; name: string };
  onClose: () => void;
  onDeleted?: () => void;
};

export default function DeleteDataTypeDialog({ projectId, dataType, onClose, onDeleted }: Props) {
  const t = useT("dataType");
  const { remove, removeWithContents } = useDataTypeMutations(projectId);
  const { data: canDelete, isLoading } = useDataTypeCanDelete(projectId, dataType.id, true);
  const [typedName, setTypedName] = useState("");
  // Something still uses the type: a plain delete is refused, so the dialog offers to cut those references instead.
  const cascade = canDelete?.canDelete === false;
  const mutation = cascade ? removeWithContents : remove;
  const plan = canDelete?.planHash;

  const callbacks = {
    onSuccess: () => {
      toast.success(translate("dataType", "toast.deleted", { name: dataType.name }));
      onClose();
      onDeleted?.();
    },
    onError: (e: unknown) => toast.error(apiErrorMessage(e, "ERR_CLIENT_DATA_TYPE_DELETE_FAILED")),
  };

  const confirm = () => {
    if (!cascade) return remove.mutate(dataType.id, callbacks);
    if (plan) removeWithContents.mutate({ id: dataType.id, plan }, callbacks);
  };

  return (
    <ConfirmDialog
      title={t("deleteTitle", { name: dataType.name })}
      message={cascade ? t("cascadeMessage", { name: dataType.name }) : t("deleteMessage")}
      confirmLabel={mutation.isPending ? t("deleting") : cascade ? t("cascade") : t("delete")}
      isBusy={mutation.isPending}
      confirmDisabled={cascade && (typedName !== dataType.name || !plan)}
      onCancel={onClose}
      onConfirm={confirm}>
      <ReferencesPanel result={canDelete} isLoading={isLoading} />
      {cascade && <TypeToConfirm name={dataType.name} value={typedName} onChange={setTypedName} />}
    </ConfirmDialog>
  );
}
