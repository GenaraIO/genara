"use client";

import { ConfirmDialog, ReferencesPanel } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useRuleSetCanDelete, useRuleSetMutations } from "../../hooks";

type Props = {
  projectId: string;
  ruleSet: { id: string; name: string; usedCount: number };
  onClose: () => void;
  onDeleted?: () => void;
};

export default function DeleteRuleSetDialog({ projectId, ruleSet, onClose, onDeleted }: Props) {
  const t = useT("ruleSets");
  const { remove } = useRuleSetMutations(projectId);
  const { data: canDelete, isLoading } = useRuleSetCanDelete(projectId, ruleSet.id, true);
  const count = ruleSet.usedCount;

  const confirm = () =>
    remove.mutate(ruleSet.id, {
      onSuccess: () => {
        toast.success(translate("ruleSets", "toast.deleted", { name: ruleSet.name }), {
          ...(count > 0 ? { detail: translate("ruleSets", "toast.deletedDetail", { count }) } : {}),
        });
        onClose();
        onDeleted?.();
      },
      onError: (e) => toast.error(apiErrorMessage(e, "ERR_CLIENT_RULE_SET_DELETE_FAILED")),
    });

  return (
    <ConfirmDialog
      title={t("delete.title")}
      message={
        count > 0
          ? t("delete.message", { name: ruleSet.name, count })
          : t("delete.messageUnused", { name: ruleSet.name })
      }
      confirmLabel={t("delete.title")}
      isBusy={remove.isPending}
      onCancel={onClose}
      onConfirm={confirm}>
      <ReferencesPanel result={canDelete} isLoading={isLoading} />
    </ConfirmDialog>
  );
}
