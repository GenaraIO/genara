"use client";

import { useState } from "react";
import { ConfirmDialog, ReferencesPanel, TypeToConfirm } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useEventCanDelete, useEventMutations } from "../../hooks";

type Props = {
  projectId: string;
  event: { id: string; name: string };
  onClose: () => void;
  onDeleted?: () => void;
};

export default function DeleteEventDialog({ projectId, event, onClose, onDeleted }: Props) {
  const t = useT("pages");
  const tCommon = useT("common");
  const { remove, removeWithContents } = useEventMutations(projectId);
  const { data: canDelete, isLoading } = useEventCanDelete(projectId, event.id, true);
  const [typedName, setTypedName] = useState("");
  // A workflow still draws it: a plain delete is refused, so the dialog offers to take those elements out of the workflows.
  const cascade = canDelete?.canDelete === false;
  const mutation = cascade ? removeWithContents : remove;
  const plan = canDelete?.planHash;

  const confirm = async () => {
    try {
      if (cascade) {
        if (!plan) return;
        await removeWithContents.mutateAsync({ id: event.id, plan });
      } else {
        await remove.mutateAsync(event.id);
      }
      toast.success(translate("pages", "events.deleted", { name: event.name }));
      onClose();
      onDeleted?.();
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_EVENT_DELETE_FAILED"));
    }
  };

  return (
    <ConfirmDialog
      title={t("events.deleteTitle", { name: event.name })}
      message={cascade ? t("events.cascadeMessage", { name: event.name }) : t("events.deleteMessage")}
      confirmLabel={mutation.isPending ? tCommon("action.deleting") : cascade ? t("events.cascade") : tCommon("action.delete")}
      isBusy={mutation.isPending}
      confirmDisabled={cascade && (typedName !== event.name || !plan)}
      onCancel={onClose}
      onConfirm={confirm}>
      <ReferencesPanel result={canDelete} isLoading={isLoading} />
      {cascade && <TypeToConfirm name={event.name} value={typedName} onChange={setTypedName} />}
    </ConfirmDialog>
  );
}
