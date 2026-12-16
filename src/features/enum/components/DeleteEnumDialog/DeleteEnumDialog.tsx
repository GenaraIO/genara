"use client";

import { ConfirmDialog, ReferencesPanel } from "@/components/ui";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useEnumMutations } from "../../hooks";
import type { EnumUse } from "../../model";

type Props = {
  projectId: string;
  definition: { id: string; name: string };
  uses: EnumUse[];
  onClose: () => void;
  onDeleted?: () => void;
};

export default function DeleteEnumDialog({ projectId, definition, uses, onClose, onDeleted }: Props) {
  const t = useT("enum");
  const tCommon = useT("common");
  const { remove } = useEnumMutations(projectId);
  const inUse = uses.length > 0;
  const result = {
    canDelete: !inUse,
    references: [
      { type: "field", label: "Fields", items: uses.map((use) => ({ id: `${use.kind}:${use.owner}.${use.name}`, label: `${use.owner}.${use.name}` })) },
    ],
  };

  const confirm = async () => {
    try {
      await remove.mutateAsync(definition.id);
      toast.success(translate("enum", "toast.deleted", { name: definition.name }));
      onClose();
      onDeleted?.();
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_ENUM_DELETE_FAILED"));
    }
  };

  return (
    <ConfirmDialog
      title={t("delete.title", { name: definition.name })}
      message={t("delete.message")}
      confirmLabel={remove.isPending ? tCommon("action.deleting") : tCommon("action.delete")}
      isBusy={remove.isPending}
      confirmDisabled={inUse}
      onCancel={onClose}
      onConfirm={confirm}>
      <ReferencesPanel result={result} isLoading={false} />
    </ConfirmDialog>
  );
}
