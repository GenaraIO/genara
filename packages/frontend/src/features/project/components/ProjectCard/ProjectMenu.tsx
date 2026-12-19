"use client";

import { useRouter } from "next/navigation";
import { Copy, ExternalLink, MoreHorizontal, Pencil, Star, Trash2 } from "lucide-react";
import { useT } from "@/i18n";
import { ContextMenu } from "@/components/ui";
import type { ProjectCardProps } from "./ProjectCard";
import styles from "./ProjectCard.module.scss";

export default function ProjectMenu({
  project,
  href,
  onToggleStar,
  onEdit,
  onDelete,
  onDuplicate,
}: ProjectCardProps) {
  const t = useT("project");
  const tCommon = useT("common");
  const router = useRouter();

  return (
    <ContextMenu>
      <ContextMenu.Trigger trigger="click" align="end">
        <button type="button" className={styles.iconButton} aria-label={tCommon("options")}>
          <MoreHorizontal size={16} />
        </button>
      </ContextMenu.Trigger>

      <ContextMenu.Content>
        {href && (
          <ContextMenu.Item icon={<ExternalLink size={14} />} onClick={() => router.push(href)}>
            {t("card.open")}
          </ContextMenu.Item>
        )}
        <ContextMenu.Item icon={<Pencil size={14} />} onClick={() => onEdit(project)}>
          {tCommon("action.edit")}
        </ContextMenu.Item>
        <ContextMenu.Item icon={<Star size={14} />} onClick={() => onToggleStar(project.id)}>
          {project.starred ? t("card.removeStar") : t("card.addStar")}
        </ContextMenu.Item>
        {onDuplicate && (
          <ContextMenu.Item icon={<Copy size={14} />} onClick={() => onDuplicate(project.id)}>
            {t("card.duplicate")}
          </ContextMenu.Item>
        )}
        <ContextMenu.Separator />
        <ContextMenu.DestructiveItem icon={<Trash2 size={14} />} onClick={() => onDelete(project.id)}>
          {t("card.delete")}
        </ContextMenu.DestructiveItem>
      </ContextMenu.Content>
    </ContextMenu>
  );
}
