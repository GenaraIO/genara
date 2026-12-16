"use client";

import { useState } from "react";
import { ConfirmDialog, ReferencesPanel, TypeToConfirm } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useCollectionCanDelete, useCollectionMutations } from "../../hooks";

type Props = {
  projectId: string;
  collection: { id: string; name: string };
  onClose: () => void;
  onDeleted?: () => void;
};

export default function DeleteCollectionDialog({ projectId, collection, onClose, onDeleted }: Props) {
  const t = useT("collection");
  const { remove, removeWithContents } = useCollectionMutations(projectId);
  const { data: canDelete, isLoading } = useCollectionCanDelete(projectId, collection.id, true);
  const [typedName, setTypedName] = useState("");
  // Another collection references this one: a plain delete is refused, so the dialog offers to cut those references instead.
  const cascade = canDelete?.canDelete === false;
  const mutation = cascade ? removeWithContents : remove;

  const plan = canDelete?.planHash;

  const callbacks = {
    onSuccess: () => {
      toast.success(translate("collection", "editor.deleted", { name: collection.name }));
      onClose();
      onDeleted?.();
    },
    onError: (e: unknown) => toast.error(apiErrorMessage(e, "ERR_CLIENT_COLLECTION_DELETE_FAILED")),
  };

  const confirm = () => {
    if (!cascade) return remove.mutate(collection.id, callbacks);
    if (plan) removeWithContents.mutate({ id: collection.id, plan }, callbacks);
  };

  return (
    <ConfirmDialog
      title={t("editor.deleteTitle", { name: collection.name })}
      message={cascade ? t("editor.cascadeMessage", { name: collection.name }) : t("editor.deleteMessage")}
      confirmLabel={mutation.isPending ? t("editor.deleting") : cascade ? t("editor.cascade") : t("editor.delete")}
      isBusy={mutation.isPending}
      confirmDisabled={cascade && (typedName !== collection.name || !plan)}
      onCancel={onClose}
      onConfirm={confirm}>
      <ReferencesPanel result={canDelete} isLoading={isLoading} />
      {cascade && <TypeToConfirm name={collection.name} value={typedName} onChange={setTypedName} />}
    </ConfirmDialog>
  );
}
