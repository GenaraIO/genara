"use client";

import { useState } from "react";
import { ConfirmDialog, ReferencesPanel, TypeToConfirm } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useEndpointCanDelete, useEndpointMutations } from "../../hooks";

type Props = {
  projectId: string;
  endpoint: { id: string; serviceId: string; name: string; method: string; path: string };
  onClose: () => void;
  onDeleted?: () => void;
};

export default function DeleteEndpointDialog({ projectId, endpoint, onClose, onDeleted }: Props) {
  const t = useT("endpoint");
  const tCommon = useT("common");
  const { remove, removeWithContents } = useEndpointMutations(projectId);
  const { data: canDelete, isLoading } = useEndpointCanDelete(projectId, endpoint.serviceId, endpoint.id, true);
  const [typedName, setTypedName] = useState("");
  // A workflow still draws it: a plain delete is refused, so the dialog offers to take those elements out of the workflows.
  const cascade = canDelete?.canDelete === false;
  const mutation = cascade ? removeWithContents : remove;
  const plan = canDelete?.planHash;

  const confirm = async () => {
    try {
      if (cascade) {
        if (!plan) return;
        await removeWithContents.mutateAsync({ serviceId: endpoint.serviceId, id: endpoint.id, plan });
      } else {
        await remove.mutateAsync({ serviceId: endpoint.serviceId, id: endpoint.id });
      }
      toast.success(translate("endpoint", "toast.deleted", { name: endpoint.name }), {
        detail: `${endpoint.method} ${endpoint.path}`,
      });
      onClose();
      onDeleted?.();
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_ENDPOINT_DELETE_FAILED"));
    }
  };

  return (
    <ConfirmDialog
      title={t("deleteTitle", { name: endpoint.name })}
      message={cascade ? t("cascadeMessage", { name: endpoint.name }) : t("deleteMessage")}
      confirmLabel={mutation.isPending ? tCommon("action.deleting") : cascade ? t("cascade") : t("delete")}
      isBusy={mutation.isPending}
      confirmDisabled={cascade && (typedName !== endpoint.name || !plan)}
      onCancel={onClose}
      onConfirm={confirm}>
      <ReferencesPanel result={canDelete} isLoading={isLoading} />
      {cascade && <TypeToConfirm name={endpoint.name} value={typedName} onChange={setTypedName} />}
    </ConfirmDialog>
  );
}
