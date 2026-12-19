"use client";

import { useState } from "react";
import { ConfirmDialog, ReferencesPanel, TypeToConfirm } from "@/components/ui";
import { translate, useT } from "@/i18n";
import type { ResourceKind } from "@core/schemas/resource";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useResourceCanDelete, useResourceMutations } from "../../hooks";

type Props = {
  projectId: string;
  kind: ResourceKind;
  resource: { id: string; name: string };
  message: string;
  onClose: () => void;
  onDeleted?: () => void;
};

export default function DeleteDatabaseDialog({ projectId, kind, resource, message, onClose, onDeleted }: Props) {
  const t = useT("database");
  const tCommon = useT("common");
  const { remove, removeWithContents } = useResourceMutations(projectId, kind);
  const { data: canDelete, isLoading } = useResourceCanDelete(projectId, kind, resource.id, true);
  const [typedName, setTypedName] = useState("");
  // Tables, collections or workflow arrows still use it: a plain delete is refused, so the dialog offers to take them along.
  const cascade = canDelete?.canDelete === false;
  const mutation = cascade ? removeWithContents : remove;

  const plan = canDelete?.planHash;

  const callbacks = {
    onSuccess: () => {
      toast.success(translate("database", "detail.deleted", { name: resource.name }));
      onClose();
      onDeleted?.();
    },
    onError: (e: unknown) => toast.error(apiErrorMessage(e, "ERR_CLIENT_DATABASE_SAVE_FAILED")),
  };

  const confirm = () => {
    if (!cascade) return remove.mutate(resource.id, callbacks);
    if (plan) removeWithContents.mutate({ id: resource.id, plan }, callbacks);
  };

  return (
    <ConfirmDialog
      title={t("detail.deleteTitle", { name: resource.name })}
      message={cascade ? t("detail.cascadeMessage", { name: resource.name }) : message}
      confirmLabel={mutation.isPending ? tCommon("action.deleting") : cascade ? t("detail.cascade") : t("detail.deleteDatabase")}
      isBusy={mutation.isPending}
      confirmDisabled={cascade && (typedName !== resource.name || !plan)}
      onCancel={onClose}
      onConfirm={confirm}>
      <ReferencesPanel result={canDelete} isLoading={isLoading} />
      {cascade && <TypeToConfirm name={resource.name} value={typedName} onChange={setTypedName} />}
    </ConfirmDialog>
  );
}
