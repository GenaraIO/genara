"use client";

import { useState, type ReactNode } from "react";
import { ConfirmDialog } from "@/components/ui";
import { useEntityRemove, useVersionRestore } from "@/features/project";
import type { ActivityFeedEntry } from "@/features/project";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useT } from "@/i18n";
import { changeTitle, type RevertPlan } from "./changePresentation";

interface RevertButtonProps {
  entry: ActivityFeedEntry;
  plan: Exclude<RevertPlan, { kind: "none" }>;
  projectId: string;
  // An endpoint's delete route needs its service.
  serviceId?: string;
  className?: string;
  children?: ReactNode;
}

export default function RevertButton({ entry, plan, projectId, serviceId, className, children }: RevertButtonProps) {
  const t = useT("history");
  const [confirming, setConfirming] = useState(false);
  const restore = useVersionRestore(projectId);
  const remove = useEntityRemove(projectId);
  const isBusy = restore.isPending || remove.isPending;
  const kind = changeTitle(entry).kind;

  const confirm = async () => {
    try {
      if (plan.kind === "remove") {
        await remove.mutateAsync({ entityType: entry.entityType, entityId: entry.entityId, serviceId });
        setConfirming(false);
        toast.success(t("revert.deleted", { kind, name: entry.entityName }));
        return;
      }
      await restore.mutateAsync({ entityType: entry.entityType, entityId: entry.entityId, version: plan.version });
      setConfirming(false);
      toast.success(t("revert.restored", { kind, name: entry.entityName, version: plan.version }));
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_HISTORY_RESTORE_FAILED"));
    }
  };

  return (
    <>
      <button type="button" className={className} onClick={() => setConfirming(true)} disabled={isBusy}>
        {children ?? plan.label}
      </button>
      {confirming && (
        <ConfirmDialog
          title={plan.label}
          message={plan.note}
          confirmLabel={isBusy ? t("revert.working") : plan.kind === "remove" ? t("revert.delete") : t("revert.revert")}
          tone={plan.kind === "remove" ? "destructive" : "neutral"}
          isBusy={isBusy}
          onCancel={() => setConfirming(false)}
          onConfirm={confirm}
        />
      )}
    </>
  );
}
