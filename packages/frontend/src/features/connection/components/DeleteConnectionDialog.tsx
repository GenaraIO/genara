"use client";

import { ConfirmDialog, ReferencesPanel } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import type { ConnectionResponse } from "@core/schemas/connection";
import { useConnectionCanDelete, useConnectionMutations } from "../hooks";

type Props = { projectId: string; connection: ConnectionResponse; onClose: () => void };

const nameOf = (end: ConnectionResponse["from"]) => end.label || end.id;

/** Deleting a connection takes the access away; when flows draw it, it also leaves them. */
export default function DeleteConnectionDialog({ projectId, connection, onClose }: Props) {
  const t = useT("connection");
  const tCommon = useT("common");
  const { remove } = useConnectionMutations(projectId);
  const { data: canDelete, isLoading } = useConnectionCanDelete(projectId, connection.id, true);
  const cascade = canDelete?.canDelete === false;
  const plan = canDelete?.planHash;
  const name = `${nameOf(connection.from)} → ${nameOf(connection.to)}`;

  const confirm = async () => {
    try {
      await remove.mutateAsync({ id: connection.id, ...(cascade && plan ? { plan } : {}) });
      toast.success(translate("connection", "toast.deleted", { name }));
      onClose();
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_CONNECTION_SAVE_FAILED"));
    }
  };

  return (
    <ConfirmDialog
      title={t("delete.title")}
      message={cascade ? t("delete.cascadeMessage", { name }) : t("delete.message", { name })}
      confirmLabel={remove.isPending ? tCommon("action.deleting") : tCommon("action.delete")}
      isBusy={remove.isPending}
      confirmDisabled={isLoading || (cascade && !plan)}
      onCancel={onClose}
      onConfirm={confirm}>
      <ReferencesPanel result={canDelete} isLoading={isLoading} />
    </ConfirmDialog>
  );
}
