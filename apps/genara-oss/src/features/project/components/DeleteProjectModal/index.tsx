"use client";

import { useState } from "react";
import { Modal, TypeToConfirm, useModalContext } from "@/components/ui";
import { useServices } from "@/features/service";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { useProjectMutations } from "../../hooks";
import type { ProjectResponse } from "../../types";
import ImpactNotice from "../ImpactNotice/ImpactNotice";
import { useT } from "@/i18n";
import styles from "./DeleteProjectModal.module.scss";

interface DeleteProjectModalProps {
  project: ProjectResponse | null;
  onClose: () => void;
  onDeleted?: () => void;
}

export default function DeleteProjectModal({ project, onClose, onDeleted }: DeleteProjectModalProps) {
  return (
    <Modal open={project !== null} onOpenChange={(open) => !open && onClose()}>
      {project && <DeleteProjectContent project={project} onDeleted={onDeleted} />}
    </Modal>
  );
}

function DeleteProjectContent({
  project,
  onDeleted,
}: {
  project: ProjectResponse;
  onDeleted?: () => void;
}) {
  const t = useT("project");
  const tCommon = useT("common");
  const { close } = useModalContext();
  const { remove, restore } = useProjectMutations();
  const { data: services = [] } = useServices(project.id);
  const [typed, setTyped] = useState("");
  const confirmed = typed === project.name;
  const busy = remove.isPending;

  const undo = async () => {
    try {
      await restore.mutateAsync(project.id);
      toast.success(t("del.restored", { name: project.name }));
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_PROJECT_DELETE_FAILED"));
    }
  };

  const submit = async () => {
    if (!confirmed) return;
    try {
      const { purged } = await remove.mutateAsync(project.id);
      close();
      if (purged) toast.success(t("del.purged", { name: project.name }), { detail: t("del.purgedDetail") });
      else
        toast.success(t("del.deleted", { name: project.name }), {
          detail: t("del.deletedDetail"),
          action: { label: t("del.undo"), onClick: undo },
        });
      onDeleted?.();
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_PROJECT_DELETE_FAILED"));
    }
  };

  return (
    <Modal.Content className={styles.dialog}>
      <Modal.Header className={styles.header}>
        <div>
          <h2 className={styles.title}>
            {t.rich("del.title", { name: () => <span className={styles.name}>{project.name}</span> })}
          </h2>
          <p className={styles.description}>{t("del.lead")}</p>
        </div>
        <Modal.Close />
      </Modal.Header>

      <Modal.Body className={styles.body}>
        <ImpactNotice tone="danger" title={t("del.what")}>
          <ImpactNotice.Item title={t("del.services", { count: services.length })}>
            {t("del.servicesText")}
          </ImpactNotice.Item>
          <ImpactNotice.Item title={t("del.access")}>{t("del.accessText")}</ImpactNotice.Item>
          <ImpactNotice.Item title={t("del.repos")}>{t("del.reposText")}</ImpactNotice.Item>
        </ImpactNotice>

        <TypeToConfirm name={project.name} value={typed} onChange={setTyped} disabled={busy} />
      </Modal.Body>

      <Modal.Footer className={styles.footer}>
        <button
          type="button"
          className="secondary-button medium-button"
          onClick={close}
          disabled={busy}>
          {tCommon("action.cancel")}
        </button>
        <button
          type="button"
          className="danger-button medium-button"
          onClick={submit}
          disabled={!confirmed || busy}>
          {busy ? tCommon("action.deleting") : t("del.submit")}
        </button>
      </Modal.Footer>
    </Modal.Content>
  );
}
