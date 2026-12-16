"use client";

import { useState } from "react";
import { ConfirmDialog, ReferencesPanel, TypeToConfirm } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useTableCanDelete, useTableMutations } from "../../hooks";

type Props = {
  projectId: string;
  table: { id: string; name: string };
  onClose: () => void;
  onDeleted?: () => void;
};

export default function DeleteTableDialog({ projectId, table, onClose, onDeleted }: Props) {
  const t = useT("table");
  const { remove, removeWithContents } = useTableMutations(projectId);
  const { data: canDelete, isLoading } = useTableCanDelete(projectId, table.id, true);
  const [typedName, setTypedName] = useState("");
  // Another table points at this one: a plain delete is refused, so the dialog offers to cut those foreign keys instead.
  const cascade = canDelete?.canDelete === false;
  const mutation = cascade ? removeWithContents : remove;

  const plan = canDelete?.planHash;

  const callbacks = {
    onSuccess: () => {
      toast.success(translate("table", "toast.deleted", { name: table.name }));
      onClose();
      onDeleted?.();
    },
    onError: (e: unknown) => toast.error(apiErrorMessage(e, "ERR_CLIENT_TABLE_DELETE_FAILED")),
  };

  const confirm = () => {
    if (!cascade) return remove.mutate(table.id, callbacks);
    if (plan) removeWithContents.mutate({ id: table.id, plan }, callbacks);
  };

  return (
    <ConfirmDialog
      title={t("delete.title", { name: table.name })}
      message={cascade ? t("delete.cascadeMessage", { name: table.name }) : t("delete.message")}
      confirmLabel={mutation.isPending ? t("deleting") : cascade ? t("delete.cascade") : t("delete")}
      isBusy={mutation.isPending}
      confirmDisabled={cascade && (typedName !== table.name || !plan)}
      onCancel={onClose}
      onConfirm={confirm}>
      <ReferencesPanel result={canDelete} isLoading={isLoading} />
      {cascade && <TypeToConfirm name={table.name} value={typedName} onChange={setTypedName} />}
    </ConfirmDialog>
  );
}
