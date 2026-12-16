"use client";

import { useState } from "react";
import { ConfirmDialog, ReferencesPanel, TypeToConfirm } from "@/components/ui";
import { useServiceCanDelete, useServiceMutations, type ServiceResponse } from "@/features/service";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useAppRouter, type ProjectRef } from "@/utils/routes";
import styles from "./DeleteServiceDialog.module.scss";

type Props = {
  projectId: string;
  projectRef: ProjectRef;
  service: ServiceResponse;
  onClose: () => void;
};

export default function DeleteServiceDialog({ projectId, projectRef, service, onClose }: Props) {
  const t = useT("serviceDetail");
  const router = useAppRouter();
  const { remove, removeWithContents } = useServiceMutations(projectId);
  const { data: canDelete, isLoading } = useServiceCanDelete(projectId, service.id, true);
  const [typedName, setTypedName] = useState("");
  // Something still points at the service: a plain delete is refused, so the dialog offers the cascade instead.
  const cascade = canDelete?.canDelete === false;
  const mutation = cascade ? removeWithContents : remove;
  const plan = canDelete?.planHash;

  const confirm = async () => {
    try {
      if (cascade) {
        if (!plan) return;
        await removeWithContents.mutateAsync({ id: service.id, plan });
      } else {
        await remove.mutateAsync(service.id);
      }
      onClose();
      router.toProjectServices(projectRef);
      toast.success(translate("serviceDetail", "delete.done", { name: service.name }));
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_SERVICE_DELETE_FAILED"));
    }
  };

  return (
    <ConfirmDialog
      title={t("delete.title")}
      message={cascade ? t("delete.cascadeMessage", { name: service.name }) : t("delete.message", { name: service.name })}
      confirmLabel={cascade ? t("delete.cascade") : t("delete.title")}
      isBusy={mutation.isPending}
      confirmDisabled={typedName !== service.name || (cascade && !plan)}
      onCancel={onClose}
      onConfirm={confirm}>
      <ReferencesPanel result={canDelete} isLoading={isLoading} />
      <div className={styles.confirmName}>
        <TypeToConfirm name={service.name} value={typedName} onChange={setTypedName} />
      </div>
    </ConfirmDialog>
  );
}
