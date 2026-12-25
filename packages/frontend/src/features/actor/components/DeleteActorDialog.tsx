"use client";

import { useState } from "react";
import { ConfirmDialog, ReferencesPanel, TypeToConfirm } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import type { ActorResponse } from "@core/schemas/connection";
import { useActorCanDelete, useActorMutations } from "../hooks";

type Props = { projectId: string; actor: ActorResponse; onClose: () => void; onDeleted?: () => void };

export default function DeleteActorDialog({ projectId, actor, onClose, onDeleted }: Props) {
  const t = useT("connection");
  const tCommon = useT("common");
  const { remove } = useActorMutations(projectId);
  const { data: canDelete, isLoading } = useActorCanDelete(projectId, actor.id, true);
  const [typed, setTyped] = useState("");
  // Its connections go along once confirmed.
  const cascade = canDelete?.canDelete === false;
  const plan = canDelete?.planHash;

  const confirm = async () => {
    try {
      await remove.mutateAsync({ id: actor.id, ...(cascade && plan ? { plan } : {}) });
      toast.success(translate("connection", "actors.deleted", { name: actor.name }));
      onClose();
      onDeleted?.();
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_ACTOR_SAVE_FAILED"));
    }
  };

  return (
    <ConfirmDialog
      title={t("actors.deleteTitle", { name: actor.name })}
      message={cascade ? t("actors.cascadeMessage", { name: actor.name }) : t("actors.deleteMessage")}
      confirmLabel={remove.isPending ? tCommon("action.deleting") : tCommon("action.delete")}
      isBusy={remove.isPending}
      confirmDisabled={isLoading || (cascade && (typed !== actor.name || !plan))}
      onCancel={onClose}
      onConfirm={confirm}>
      <ReferencesPanel result={canDelete} isLoading={isLoading} />
      {cascade && <TypeToConfirm name={actor.name} value={typed} onChange={setTyped} />}
    </ConfirmDialog>
  );
}
