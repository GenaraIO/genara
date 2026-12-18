"use client";

import type { ReactNode } from "react";
import { ArrowDown, Code, Layers, Star } from "lucide-react";
import { useT } from "@/i18n";
import { formatTimeAgo } from "@/utils/dateTime/time-formater";
import { Tooltip } from "@/components/ui";
import type { ProjectCardProps } from "../ProjectCard/ProjectCard";
import ProjectMenu from "../ProjectCard/ProjectMenu";
import type { ProjectListSort } from "../../api";
import styles from "./ProjectTable.module.scss";

const VISIBLE_TAGS = 2;

type Column = { key: string; sort?: ProjectListSort; className?: string };

const COLUMNS: Column[] = [
  { key: "project", sort: "name" },
  { key: "stack", className: styles.stackCell },
  { key: "tags", className: styles.tagsCell },
  { key: "size", sort: "services", className: styles.sizeCell },
  { key: "updated", sort: "updated" },
  { key: "actions", className: styles.actions },
];

interface ProjectTableProps {
  sort: ProjectListSort;
  onSortChange: (sort: ProjectListSort) => void;
  children: ReactNode;
}

/** The project list as rows: the same data as the cards, better from about ten projects on. */
function ProjectTableRoot({ sort, onSortChange, children }: ProjectTableProps) {
  const t = useT("pages");

  return (
    <div className={styles.table} role="table" aria-label={t("projects.table.label")}>
      <div className={`${styles.row} ${styles.head}`} role="row">
        {COLUMNS.map((column) => {
          const label = column.key === "actions" ? "" : t(`projects.table.${column.key}` as "projects.table.project");
          return (
            <span key={column.key} className={column.className} role="columnheader">
              {column.sort ? (
                <button
                  type="button"
                  className={`${styles.sortButton} ${sort === column.sort ? styles.sortActive : ""}`}
                  aria-pressed={sort === column.sort}
                  onClick={() => onSortChange(column.sort!)}>
                  {label}
                  {sort === column.sort && <ArrowDown size={11} aria-hidden="true" />}
                </button>
              ) : (
                label
              )}
            </span>
          );
        })}
      </div>
      {children}
    </div>
  );
}
ProjectTableRoot.displayName = "ProjectTable";

function ProjectTableRow(props: ProjectCardProps) {
  const { project, href, onToggleStar } = props;
  const t = useT("project");
  const shownTags = project.tags.slice(0, VISIBLE_TAGS);
  const hiddenTags = project.tags.slice(VISIBLE_TAGS);

  return (
    <a className={`${styles.row} ${styles.body}`} href={href} role="row">
      <span className={styles.projectCell} role="cell">
        <span className={styles.titleLine}>
          <span className={styles.name} title={project.name}>
            {project.name}
          </span>
          <span className={styles.slug}>{project.slug}</span>
        </span>
        <span className={styles.description} title={project.description || undefined}>
          {project.description || t("card.noDescription")}
        </span>
      </span>
      <span className={styles.stackCell} role="cell">
        {project.stack.map((entry) => (
          <span key={entry.id} className={styles.stackChip}>
            {entry.mark}
            {entry.label}
          </span>
        ))}
      </span>
      <span className={styles.tagsCell} role="cell">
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
      </span>
      <span className={styles.sizeCell} role="cell">
        <span className={styles.count} aria-label={t("card.services", { count: project.serviceCount })}>
          <Layers size={13} aria-hidden="true" />
          <span className={styles.countValue}>{project.serviceCount}</span>
        </span>
        <span className={styles.count} aria-label={t("card.endpoints", { count: project.endpointCount })}>
          <Code size={13} aria-hidden="true" />
          <span className={styles.countValue}>{project.endpointCount}</span>
        </span>
      </span>
      <span className={styles.updated} role="cell">
        {formatTimeAgo(project.updatedAt)}
      </span>
      <span className={styles.actions} role="cell">
        <button
          type="button"
          className={`${styles.iconButton} ${project.starred ? styles.starred : ""}`}
          aria-label={project.starred ? t("card.removeStar") : t("card.addStar")}
          aria-pressed={project.starred}
          onClick={(event) => {
            event.preventDefault();
            event.stopPropagation();
            onToggleStar(project.id);
          }}>
          <Star size={14} />
        </button>
        <ProjectMenu {...props} />
      </span>
    </a>
  );
}
ProjectTableRow.displayName = "ProjectTable.Row";

const ProjectTable = Object.assign(ProjectTableRoot, { Row: ProjectTableRow });

export default ProjectTable;
