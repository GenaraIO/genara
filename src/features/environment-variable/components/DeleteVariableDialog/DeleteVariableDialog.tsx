"use client";

import { ConfirmDialog, ReferencesPanel } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { buildVariableServiceReferences, deleteVariableMessage } from "../../deleteMessage";
import { useEnvironmentVariableMutations } from "../../hooks";
import type { EnvironmentVariable } from "../../types";

type Props = {
  projectId: string;
  variable: EnvironmentVariable;
  serviceNameOf: (serviceId: string) => string;
  onClose: () => void;
  onDeleted?: () => void;
};

const buildDraft = (variable: EnvironmentVariable) => ({
  key: variable.key,
  value: variable.value,
  kind: variable.kind,
  masked: variable.masked,
  appliesToFutureServices: variable.appliesToFutureServices,
  serviceIds: variable.serviceIds,
  overrides: variable.overrides,
});

export default function DeleteVariableDialog({ projectId, variable, serviceNameOf, onClose, onDeleted }: Props) {
  const t = useT("variables");
  const { remove, create } = useEnvironmentVariableMutations(projectId);

  const confirm = async () => {
    const draft = buildDraft(variable);
    try {
      await remove.mutateAsync(variable.id);
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_ENV_VAR_DELETE_FAILED"));
      return;
    }
    onClose();
    onDeleted?.();
    toast.success(translate("variables", "deleted", { key: variable.key }), {
      action: { label: translate("variables", "undo"), onClick: () => create.mutate(draft) },
    });
  };

  return (
    <ConfirmDialog
      title={t("deleteTitle", { key: variable.key })}
      message={deleteVariableMessage(variable)}
      confirmLabel={t("deleteVariable")}
      isBusy={remove.isPending}
      onCancel={onClose}
      onConfirm={confirm}>
      <ReferencesPanel result={buildVariableServiceReferences(variable, serviceNameOf)} isLoading={false} />
    </ConfirmDialog>
  );
}
