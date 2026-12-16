"use client";

import { useState } from "react";
import { RotateCcw, Trash2 } from "lucide-react";
import { Modal, useModalContext } from "@/components/ui";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useProjectMutations, useProjectTrash } from "../../hooks";
import type { TrashedProject } from "../../types";
import ImpactNotice from "../ImpactNotice/ImpactNotice";
import { useT } from "@/i18n";
import styles from "./ProjectTrash.module.scss";

const DAY_MS = 24 * 60 * 60 * 1000;

const daysLeft = (purgeAt: string) => Math.max(0, Math.ceil((new Date(purgeAt).getTime() - Date.now()) / DAY_MS));

export default function ProjectTrash({ search = "" }: { search?: string }) {
  const t = useT("project");
  const { data: trash, isLoading } = useProjectTrash();
  const { restore } = useProjectMutations();
  const [purging, setPurging] = useState<TrashedProject | null>(null);
  const items = (trash ?? []).filter((p) => p.name.toLowerCase().includes(search.toLowerCase()));

  const restoreOne = async (project: TrashedProject) => {
    try {
      await restore.mutateAsync(project.id);
      toast.success(t("del.restored", { name: project.name }));
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_PROJECT_RESTORE_FAILED"));
    }
  };

  if (isLoading) return null;

  return (
    <div>
      <PurgeProjectModal project={purging} onClose={() => setPurging(null)} />
      <p className={styles.hint}>{t("trash.hint")}</p>
      {items.length === 0 ? (
        <p className={styles.meta}>{t("trash.empty")}</p>
      ) : (
        <ul className={styles.list}>
          {items.map((project) => (
            <li key={project.id} className={styles.row}>
              <div className={styles.text}>
                <span className={styles.name}>{project.name}</span>
                <span className={styles.meta}>
                  {t("trash.left", { count: daysLeft(project.purgeAt), slug: project.slug })}
                </span>
              </div>
              <div className={styles.actions}>
                <button
                  type="button"
                  className="secondary-button small-button"
                  onClick={() => restoreOne(project)}
                  disabled={restore.isPending}>
                  <RotateCcw size={14} />
                  {t("trash.restore")}
                </button>
                <button
                  type="button"
                  className="danger-button small-button"
                  onClick={() => setPurging(project)}>
                  <Trash2 size={14} />
                  {t("trash.purge")}
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function PurgeProjectModal({ project, onClose }: { project: TrashedProject | null; onClose: () => void }) {
  return (
    <Modal open={project !== null} onOpenChange={(open) => !open && onClose()}>
      {project && <PurgeProjectContent project={project} />}
    </Modal>
  );
}

function PurgeProjectContent({ project }: { project: TrashedProject }) {
  const t = useT("project");
  const tCommon = useT("common");
  const { close } = useModalContext();
  const { purge } = useProjectMutations();
  const busy = purge.isPending;

  const submit = async () => {
    try {
      await purge.mutateAsync(project.id);
      close();
      toast.success(t("trash.purged", { name: project.name }));
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_PROJECT_PURGE_FAILED"));
    }
  };

  return (
    <Modal.Content className={styles.dialog}>
      <Modal.Header className={styles.header}>
        <div>
          <h2 className={styles.title}>{t("trash.purgeTitle", { name: project.name })}</h2>
          <p className={styles.description}>{t("trash.purgeLead")}</p>
        </div>
        <Modal.Close />
      </Modal.Header>

      <Modal.Body className={styles.body}>
        <ImpactNotice tone="danger" title={t("trash.purgeWhat")}>
          <ImpactNotice.Item title={t("trash.purgeHistory")}>{t("trash.purgeHistoryText")}</ImpactNotice.Item>
          <ImpactNotice.Item title={t("trash.purgeFinal")}>{t("trash.purgeFinalText")}</ImpactNotice.Item>
        </ImpactNotice>
      </Modal.Body>

      <Modal.Footer className={styles.footer}>
        <button type="button" className="secondary-button medium-button" onClick={close} disabled={busy}>
          {tCommon("action.cancel")}
        </button>
        <button type="button" className="danger-button medium-button" onClick={submit} disabled={busy}>
          {busy ? tCommon("action.deleting") : t("trash.purgeSubmit")}
        </button>
      </Modal.Footer>
    </Modal.Content>
  );
}
