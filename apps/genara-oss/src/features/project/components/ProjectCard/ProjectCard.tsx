"use client";

import type { ReactNode } from "react";
import { Code, Layers, Star } from "lucide-react";
import { useT } from "@/i18n";
import { formatTimeAgo } from "@/utils/dateTime/time-formater";
import { Tooltip } from "@/components/ui";
import styles from "./ProjectCard.module.scss";
import ProjectMenu from "./ProjectMenu";

export type ProjectCardStackEntry = { id: string; label: string; mark: ReactNode };

export interface ProjectCardProject {
  id: string;
  name: string;
  slug: string;
  description: string;
  starred: boolean;
  tags: string[];
  stack: ProjectCardStackEntry[];
  serviceCount: number;
  endpointCount: number;
  updatedAt: string;
}

export interface ProjectCardProps {
  project: ProjectCardProject;
  onToggleStar: (id: string) => void;
  onEdit: (project: ProjectCardProject) => void;
  onDelete: (id: string) => void;
  onDuplicate?: (id: string) => void;
  href?: string;
}

const VISIBLE_TAGS = 2;

function FooterCount({ icon, value, label }: { icon: ReactNode; value: number; label: string }) {
  return (
    <Tooltip>
      <Tooltip.Trigger>
        <span className={styles.count} aria-label={label} tabIndex={0}>
          {icon}
          <span className={styles.countValue}>{value}</span>
        </span>
      </Tooltip.Trigger>
      <Tooltip.Content>{label}</Tooltip.Content>
    </Tooltip>
  );
}

function CardMeta({ stack, tags }: { stack: ProjectCardStackEntry[]; tags: string[] }) {
  const shownTags = tags.slice(0, VISIBLE_TAGS);
  const hiddenTags = tags.slice(VISIBLE_TAGS);

  return (
    <div className={styles.meta}>
      {stack.map((entry) => (
        <Tooltip key={entry.id}>
          <Tooltip.Trigger>
            <span className={styles.mark} aria-label={entry.label} role="img" tabIndex={0}>
              {entry.mark}
            </span>
          </Tooltip.Trigger>
          <Tooltip.Content>{entry.label}</Tooltip.Content>
        </Tooltip>
      ))}
      {stack.length > 0 && tags.length > 0 && <span className={styles.metaDivider} aria-hidden="true" />}
      {shownTags.map((tag) => (
        <span key={tag} className={styles.tag} title={`#${tag}`}>
          #{tag}
        </span>
      ))}
      {hiddenTags.length > 0 && (
        <Tooltip>
          <Tooltip.Trigger>
            <span className={styles.moreTags} tabIndex={0}>
              +{hiddenTags.length}
            </span>
          </Tooltip.Trigger>
          <Tooltip.Content>{hiddenTags.map((tag) => `#${tag}`).join(" ")}</Tooltip.Content>
        </Tooltip>
      )}
    </div>
  );
}

export default function ProjectCard(props: ProjectCardProps) {
  const { project, onToggleStar, href } = props;
  const t = useT("project");

  return (
    <a className={styles.projectCard} href={href}>
      <div className={styles.header}>
        <span className={styles.identity}>
          <h3 className={styles.title} title={project.name}>
            <span className={styles.name}>{project.name}</span>
          </h3>
          <span className={styles.slug} title={project.slug}>
            {project.slug}
          </span>
        </span>
        <div className={styles.actions}>
          <button
            type="button"
            className={`${styles.iconButton} ${project.starred ? styles.starred : ""}`}
            aria-label={project.starred ? t("card.removeStar") : t("card.addStar")}
            aria-pressed={project.starred}
            onClick={(e) => {
              e.preventDefault();
              e.stopPropagation();
              onToggleStar(project.id);
            }}>
            <Star size={15} />
          </button>
          <ProjectMenu {...props} />
        </div>
      </div>

      <p className={`${styles.description} ${project.description ? "" : styles.descriptionEmpty}`}>
        {project.description || t("card.noDescription")}
      </p>

      <CardMeta stack={project.stack} tags={project.tags} />

      <div className={styles.footer}>
        <FooterCount
          icon={<Layers size={13} aria-hidden="true" />}
          value={project.serviceCount}
          label={t("card.services", { count: project.serviceCount })}
        />
        <FooterCount
          icon={<Code size={13} aria-hidden="true" />}
          value={project.endpointCount}
          label={t("card.endpoints", { count: project.endpointCount })}
        />
        <span className={styles.footerEnd}>
          <span className={styles.updated}>{formatTimeAgo(project.updatedAt)}</span>
        </span>
      </div>
    </a>
  );
}
