"use client";

import { useState } from "react";
import Link from "next/link";
import { ChevronDown, Download, MoreHorizontal, Pencil, Plus, Trash2 } from "lucide-react";
import { ContextMenu } from "@/components/ui";
import { DeleteServiceDialog, type ServiceResponse } from "@/features/service";
import { useT } from "@/i18n";
import { ROUTES, useAppRouter, type ProjectRef } from "@/utils/routes";
import type { ServiceActions } from "../shared";
import styles from "./ServiceHeader.module.scss";
import shared from "../shared/shared.module.scss";

type Props = { projectId: string; projectRef: ProjectRef; service: ServiceResponse; actions: ServiceActions };

function AddMenu({ serviceName, actions }: { serviceName: string; actions: ServiceActions }) {
  const t = useT("serviceDetail");
  return (
    <ContextMenu>
      <ContextMenu.Trigger trigger="click" align="end">
        <button type="button" className={shared.buttonPrimary}>
          <Plus size={12} strokeWidth={2.2} />
          {t("header.add")}
          <ChevronDown size={10} strokeWidth={2.2} className={styles.buttonChevron} />
        </button>
      </ContextMenu.Trigger>
      <ContextMenu.Content className={styles.menu}>
        <ContextMenu.Label className={styles.menuLabel}>{t("header.addTo", { name: serviceName })}</ContextMenu.Label>
        <ContextMenu.Item shortcut="E" onClick={actions.newEndpoint}>
          {t("header.endpoint")}
        </ContextMenu.Item>
        <ContextMenu.Item shortcut="T" onClick={actions.newType}>
          {t("header.dataType")}
        </ContextMenu.Item>
        <ContextMenu.Item shortcut="V" onClick={actions.newEvent}>
          {t("header.event")}
        </ContextMenu.Item>
        <ContextMenu.Item onClick={() => actions.goTab("vars")}>{t("header.override")}</ContextMenu.Item>
        <ContextMenu.Item onClick={() => actions.goTab("plugins")}>{t("header.plugin")}</ContextMenu.Item>
      </ContextMenu.Content>
    </ContextMenu>
  );
}

function MoreMenu({ onEdit, onDelete }: { onEdit: () => void; onDelete: () => void }) {
  const t = useT("serviceDetail");
  return (
    <ContextMenu>
      <ContextMenu.Trigger trigger="click" align="end">
        <button type="button" className={styles.iconButton} aria-label={t("header.more")}>
          <MoreHorizontal size={14} />
        </button>
      </ContextMenu.Trigger>
      <ContextMenu.Content>
        <ContextMenu.Item icon={<Pencil size={14} />} onClick={onEdit}>
          {t("header.edit")}
        </ContextMenu.Item>
        <ContextMenu.Separator />
        <ContextMenu.DestructiveItem icon={<Trash2 size={14} />} onClick={onDelete}>
          {t("header.delete")}
        </ContextMenu.DestructiveItem>
      </ContextMenu.Content>
    </ContextMenu>
  );
}

export default function HeaderActions({ projectId, projectRef, service, actions }: Props) {
  const t = useT("serviceDetail");
  const router = useAppRouter();
  const [deleting, setDeleting] = useState(false);

  return (
    <div className={styles.headerActions}>
      {deleting && (
        <DeleteServiceDialog
          projectId={projectId}
          service={service}
          onClose={() => setDeleting(false)}
          onDeleted={() => router.toProjectServices(projectRef)}
        />
      )}
      <Link href={ROUTES.projectExport(projectRef)} className={shared.button}>
        <Download size={12} className={styles.buttonIcon} />
        {t("header.export")}
      </Link>
      <AddMenu serviceName={service.name} actions={actions} />
      <MoreMenu onEdit={() => actions.goTab("settings")} onDelete={() => setDeleting(true)} />
    </div>
  );
}
