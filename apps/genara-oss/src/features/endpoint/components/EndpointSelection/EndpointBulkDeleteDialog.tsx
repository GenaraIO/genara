"use client";

import { useState } from "react";
import { Check, Loader2 } from "lucide-react";
import { ConfirmDialog } from "@/components/ui";
import { useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useEndpointMutations } from "../../hooks";
import type { EndpointResponse } from "../../types";
import styles from "./EndpointSelection.module.scss";

type RowState = { state: "running" } | { state: "deleted" } | { state: "refused"; reason: string };
type Phase = "confirm" | "running" | "done";

export type BulkEndpoint = EndpointResponse & { serviceId: string };

interface EndpointBulkDeleteDialogProps {
  projectId: string;
  endpoints: BulkEndpoint[];
  // Gets the ids that were refused, so they can stay selected.
  onClose: (refusedIds: string[]) => void;
}

export default function EndpointBulkDeleteDialog({ projectId, endpoints, onClose }: EndpointBulkDeleteDialogProps) {
  const t = useT("endpoint");
  const tCommon = useT("common");
  const { remove } = useEndpointMutations(projectId);
  const [phase, setPhase] = useState<Phase>("confirm");
  const [rows, setRows] = useState<Record<string, RowState>>({});

  const setRow = (id: string, row: RowState) => setRows((current) => ({ ...current, [id]: row }));
  const refusedIds = endpoints.filter((endpoint) => rows[endpoint.id]?.state === "refused").map((endpoint) => endpoint.id);
  const deletedCount = endpoints.filter((endpoint) => rows[endpoint.id]?.state === "deleted").length;

  // One request at a time, so each refusal stays tied to its endpoint.
  const deleteAll = async () => {
    setPhase("running");
    const deleted: BulkEndpoint[] = [];
    for (const endpoint of endpoints) {
      setRow(endpoint.id, { state: "running" });
      try {
        await remove.mutateAsync({ serviceId: endpoint.serviceId, id: endpoint.id });
        deleted.push(endpoint);
        setRow(endpoint.id, { state: "deleted" });
      } catch (error) {
        setRow(endpoint.id, { state: "refused", reason: apiErrorMessage(error, "ERR_CLIENT_ENDPOINT_DELETE_FAILED") });
      }
    }
    if (deleted.length === endpoints.length) {
      toast.success(t("bulk.deleted", { count: deleted.length }), {
        detail: deleted.map((endpoint) => `${endpoint.method} ${endpoint.path}`).join(", "),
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
          ? t("bulk.deleteDoneTitle", { deleted: deletedCount, total: endpoints.length })
          : t("bulk.deleteTitle", { count: endpoints.length })
      }
      message={isDone ? t("bulk.deleteDoneMessage") : t("bulk.deleteMessage")}
      confirmLabel={t("bulk.deleteConfirm", { count: endpoints.length })}
      cancelLabel={isDone ? tCommon("action.close") : undefined}
      isBusy={phase === "running"}
      confirmDisabled={isDone}
      closeOnEscape={phase !== "running"}
      onCancel={close}
      onConfirm={deleteAll}>
      <ul className={styles.deleteList} aria-label={t("bulk.listLabel")}>
        {endpoints.map((endpoint) => {
          const row = rows[endpoint.id];
          return (
            <li key={endpoint.id} className={styles.deleteRow}>
              <span className={styles.deleteName} title={`${endpoint.method} ${endpoint.path}`}>
                <span className={styles.deleteMethod}>{endpoint.method}</span>
                {endpoint.path}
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
