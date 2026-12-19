"use client";

import { Box, Plus } from "lucide-react";
import { useT } from "@/i18n";
import styles from "./ProjectsEmptyState.module.scss";

// One honeycomb cell, pointy side up, 45 wide and 52 tall.
const CELL = "0,-26 22.5,-13 22.5,13 0,26 -22.5,13 -22.5,-13";

// [x, y, opacity]: two clusters left and right, fading towards the outer edge.
const CELLS: [number, number, number][] = [
  [80, 120, 1],
  [102.5, 81, 1],
  [125, 120, 1],
  [102.5, 159, 1],
  [57.5, 159, 0.5],
  [35, 120, 0.35],
  [417.5, 81, 1],
  [462.5, 81, 0.5],
  [440, 120, 1],
  [485, 120, 0.35],
  [417.5, 159, 1],
];

// One cell lights up every GLOW_STEP seconds; walking the cells in steps of 5 shuffles the order.
const GLOW_STEP = 1.3;

// "start" marks the next cell with a plus (A2), "search" stays grey (A3).
function Honeycomb({ variant }: { variant: "start" | "search" }) {
  const start = variant === "start";
  const cells: [number, number, number][] = start ? CELLS : [...CELLS, [395, 120, 1]];
  const cycle = cells.length * GLOW_STEP;
  return (
    <svg
      className={start ? styles.honeycomb : styles.honeycombSearch}
      aria-hidden="true"
      viewBox="0 0 520 230"
      fill="none">
      <g className={styles.cell}>
        {cells.map(([x, y, opacity], index) => (
          <polygon
            key={`${x}-${y}`}
            transform={`translate(${x} ${y})`}
            points={CELL}
            strokeOpacity={opacity}
            style={{
              animationDuration: `${cycle}s`,
              animationDelay: `${((index * 5) % cells.length) * GLOW_STEP}s`,
            }}
          />
        ))}
      </g>
      {start && (
        <>
          <polygon className={styles.nextCell} transform="translate(395 120)" points={CELL} />
          <path className={styles.nextCellPlus} d="M395 113v14M388 120h14" />
        </>
      )}
    </svg>
  );
}

interface NoProjectsYetProps {
  onCreate: () => void;
  onTemplate: () => void;
}

/** First run: the workspace has no project, so the two ways to start sit side by side. */
export function NoProjectsYet({ onCreate, onTemplate }: NoProjectsYetProps) {
  const t = useT("pages");
  return (
    <div className={styles.firstRun}>
      <Honeycomb variant="start" />

      <div className={styles.lead}>
        <h2 className={styles.firstRunTitle}>{t("projects.firstRun.title")}</h2>
        <p className={styles.firstRunText}>{t("projects.firstRun.text")}</p>
      </div>

      <div className={styles.starts}>
        <button
          type="button"
          className={`${styles.start} ${styles.startPrimary}`}
          onClick={onCreate}>
          <span className={styles.startIcon}>
            <Plus size={16} />
          </span>
          <span className={styles.startBody}>
            <span className={styles.startName}>{t("projects.firstRun.create")}</span>
            <span className={styles.startDesc}>{t("projects.firstRun.createDesc")}</span>
          </span>
          <span className={styles.startLink}>{t("projects.firstRun.createLink")}</span>
        </button>

        <button type="button" className={styles.start} onClick={onTemplate}>
          <span className={styles.startIcon}>
            <Box size={16} />
          </span>
          <span className={styles.startBody}>
            <span className={styles.startName}>{t("projects.firstRun.template")}</span>
            <span className={styles.startDesc}>{t("projects.firstRun.templateDesc")}</span>
          </span>
          <span className={styles.startLink}>{t("projects.firstRun.templateLink")}</span>
        </button>
      </div>
    </div>
  );
}

interface NoProjectsMatchProps {
  query: string;
  /** Label of the active filter; null while "All" is selected. */
  filter: string | null;
  /** How many projects the search finds under "All"; only read while a filter is active. */
  matchesInAll: number;
  onShowAll: () => void;
  onClearSearch: () => void;
}

/** Projects exist, but search or filter hides them all: name what was searched and offer the way back. */
export function NoProjectsMatch({
  query,
  filter,
  matchesInAll,
  onShowAll,
  onClearSearch,
}: NoProjectsMatchProps) {
  const t = useT("pages");
  const title = query
    ? filter
      ? t("projects.noMatch.titleIn", { query, filter })
      : t("projects.noMatch.title", { query })
    : t("projects.noMatch.titleFilter", { filter });
  const text =
    filter && matchesInAll > 0
      ? t("projects.noMatch.inAll", { count: matchesInAll })
      : t("projects.noMatch.hint");

  return (
    <div className={styles.noMatch}>
      <Honeycomb variant="search" />

      <div className={styles.lead}>
        <h2 className={styles.noMatchTitle}>{title}</h2>
        <p className={styles.noMatchText}>{text}</p>
      </div>

      <div className={styles.noMatchActions}>
        {filter && (
          <button type="button" className="cta-button medium-button" onClick={onShowAll}>
            {query ? t("projects.noMatch.searchAll") : t("projects.noMatch.showAll")}
          </button>
        )}
        {query && (
          <button
            type="button"
            className={`${filter ? "secondary-button" : "cta-button"} medium-button`}
            onClick={onClearSearch}>
            {t("projects.noMatch.clear")}
          </button>
        )}
      </div>
    </div>
  );
}
