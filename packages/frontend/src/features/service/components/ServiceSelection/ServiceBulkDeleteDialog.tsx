"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui";
import { useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useServiceMutations } from "../../hooks";
import type { ServiceResponse } from "../../types";
import { runForEachService } from "./runForEachService";
import styles from "./ServiceSelection.module.scss";

type RowState = { state: "running" } | { state: "deleted" } | { state: "refused"; reason: string };
type Phase = "confirm" | "running" | "done";

interface ServiceBulkDeleteDialogProps {
  projectId: string;
  services: ServiceResponse[];
  // Gets the ids that were refused, so they can stay selected.
  onClose: (refusedIds: string[]) => void;
}

export default function ServiceBulkDeleteDialog({ projectId, services, onClose }: ServiceBulkDeleteDialogProps) {
  const t = useT("service");
  const tCommon = useT("common");
  const { remove } = useServiceMutations(projectId);
  const [phase, setPhase] = useState<Phase>("confirm");
  const [rows, setRows] = useState<Record<string, RowState>>({});

  const setRow = (id: string, row: RowState) => setRows((current) => ({ ...current, [id]: row }));
  const refusedIds = services.filter((service) => rows[service.id]?.state === "refused").map((service) => service.id);
  const deletedCount = services.filter((service) => rows[service.id]?.state === "deleted").length;

  // Never with cascade: a service that is still in use is refused and reported, not taken apart.
  const deleteAll = async () => {
    setPhase("running");
    const outcomes = await runForEachService(
      services,
      (service) => {
        setRow(service.id, { state: "running" });
        return remove.mutateAsync(service.id);
      },
      ({ service, error }) =>
        setRow(
          service.id,
          error
            ? { state: "refused", reason: apiErrorMessage(error, "ERR_CLIENT_SERVICE_DELETE_FAILED") }
            : { state: "deleted" },
        ),
    );
    const deleted = outcomes.filter((outcome) => !outcome.error);
    if (deleted.length === outcomes.length) {
      toast.success(t("bulk.deleted", { count: deleted.length }), {
        detail: deleted.map((outcome) => outcome.service.name).join(", "),
      });
      onClose([]);
      return;
    }
    setPhase("done");
  };

  const close = () => {
    if (phase !== "running") onClose(refusedIds);
  };

  const isDone = phase === "done";

  return (
    <ConfirmDialog
      title={
        isDone
          ? t("bulk.deleteDoneTitle", { deleted: deletedCount, total: services.length })
          : t("bulk.deleteTitle", { count: services.length })
      }
      message={isDone ? t("bulk.deleteDoneMessage") : t("bulk.deleteMessage")}
      confirmLabel={t("bulk.deleteConfirm", { count: services.length })}
      cancelLabel={isDone ? tCommon("action.close") : undefined}
      isBusy={phase === "running"}
      confirmDisabled={isDone}
      closeOnEscape={phase !== "running"}
      onCancel={close}
      onConfirm={deleteAll}>
      <ul className={styles.deleteList} aria-label={t("bulk.listLabel")}>
        {services.map((service) => {
          const row = rows[service.id];
          return (
            <li key={service.id} className={styles.deleteRow}>
              <span className={styles.deleteName} title={service.name}>
                {service.name}
              </span>
              {row?.state === "running" && (
                <span className={styles.deleteStatus}>
                  <Loader2 size={14} className={styles.spinner} aria-hidden />
                  {t("bulk.deleting")}
                </span>
              )}
              {row?.state === "deleted" && (
                <span className={`${styles.deleteStatus} ${styles.deleted}`}>
                  <Check size={14} aria-hidden />
                  {t("bulk.deletedRow")}
                </span>
              )}
              {row?.state === "refused" && (
                <span className={`${styles.deleteStatus} ${styles.refused}`} role="alert">
                  {row.reason}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </ConfirmDialog>
  );
}
