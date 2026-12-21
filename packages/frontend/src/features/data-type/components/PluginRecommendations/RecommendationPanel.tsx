"use client";

import { useId, useState } from "react";
import { PluginIcon } from "@/features/plugin";
import { intlLocale, useT } from "@/i18n";
import type { PluginRecommendationGroup, ProjectFramework, RecommendedPlugin } from "../../pluginRecommendations";
import { AddAction, BrowseLink, formatAdds, PluginName, type PluginAdder, type PluginLinks } from "./RecommendationParts";
import styles from "./PluginRecommendations.module.scss";

const PROJECT_INITIAL = 3;
const MAX_VISIBLE = 6;
const SKELETON_ROWS = 3;

interface RecommendationPanelProps {
  groups: PluginRecommendationGroup[];
  frameworks: ProjectFramework[];
  loading: boolean;
  error?: string;
  links?: PluginLinks;
  adder: PluginAdder;
  className: string;
}

function useIntro(frameworks: ProjectFramework[]): string {
  const t = useT("dataTypePlugins");
  const intro = t("panel.intro");
  const [first] = frameworks;
  if (!first) return intro;
  if (first.serviceCount === 0) return `${intro} ${t("panel.pickedDefault", { framework: first.name })}`;

  const names = new Intl.ListFormat(intlLocale(), { type: "conjunction" }).format(frameworks.map((f) => f.name));
  const count = frameworks.reduce((sum, framework) => sum + framework.serviceCount, 0);
  return `${intro} ${t("panel.picked", { count, frameworks: names })}`;
}

function RecommendationRow({ plugin, links, adder }: { plugin: RecommendedPlugin; links?: PluginLinks; adder: PluginAdder }) {
  const t = useT("dataTypePlugins");
  const detail = [formatAdds(plugin.adds, t), plugin.description].filter(Boolean).join(" · ");
  return (
    <li className={styles.row}>
      <PluginIcon pluginId={plugin.id} size={16} box={30} tinted icons={plugin.icons} />
      <span className={styles.rowText}>
        <PluginName plugin={plugin} links={links} />
        <span className={styles.detail} title={detail}>
          {detail}
        </span>
      </span>
      <AddAction plugin={plugin} adder={adder} />
    </li>
  );
}

function RecommendationGroup({
  group,
  links,
  adder,
}: {
  group: PluginRecommendationGroup;
  links?: PluginLinks;
  adder: PluginAdder;
}) {
  const t = useT("dataTypePlugins");
  const headingId = useId();
  const listId = useId();
  const [expanded, setExpanded] = useState(false);

  const all = group.kind === "project" ? group.plugins : [...group.plugins, ...group.more];
  const initial = group.kind === "project" ? PROJECT_INITIAL : group.plugins.length;
  const cap = Math.max(initial, MAX_VISIBLE);
  const togglable = Math.min(all.length, cap) > initial;
  const visible = all.slice(0, expanded ? cap : initial);
  const beyond = all.length - cap;
  const heading =
    group.kind === "project" ? t("group.project") : t("group.framework", { framework: group.frameworkName });

  return (
    <section className={styles.group} aria-labelledby={headingId}>
      <h4 id={headingId} className={styles.groupHeading}>
        {heading}
      </h4>
      <ul id={listId} className={styles.rows}>
        {visible.map((plugin) => (
          <RecommendationRow key={plugin.id} plugin={plugin} links={links} adder={adder} />
        ))}
      </ul>
      {(togglable || (beyond > 0 && links)) && (
        <div className={styles.groupFooter}>
          {togglable && (
            <button
              type="button"
              className={styles.more}
              aria-expanded={expanded}
              aria-controls={listId}
              onClick={() => setExpanded((open) => !open)}>
              {expanded
                ? t("showFewer")
                : t("showMore", { count: Math.min(all.length, cap) - initial })}
            </button>
          )}
          {(expanded || !togglable) && beyond > 0 && links && (
            <BrowseLink href={links.catalog} label={t("moreInCatalog", { count: beyond })} compact />
          )}
        </div>
      )}
    </section>
  );
}

function PanelSkeleton() {
  const t = useT("dataTypePlugins");
  return (
    <ul className={styles.rows} aria-busy="true" aria-label={t("loading")}>
      {Array.from({ length: SKELETON_ROWS }, (_, index) => (
        <li key={index} className={styles.row}>
          <span className={styles.skeletonIcon} />
          <span className={styles.rowText}>
            <span className={styles.skeletonLine} />
            <span className={`${styles.skeletonLine} ${styles.skeletonLineShort}`} />
          </span>
        </li>
      ))}
    </ul>
  );
}

export default function RecommendationPanel({
  groups,
  frameworks,
  loading,
  error,
  links,
  adder,
  className,
}: RecommendationPanelProps) {
  const t = useT("dataTypePlugins");
  const titleId = useId();
  const intro = useIntro(frameworks);
  const ready = !loading && !error;

  return (
    <section className={`${styles.panel} ${className}`} aria-labelledby={titleId}>
      <header className={styles.panelHead}>
        <h3 id={titleId} className={styles.title}>
          {t("panel.title")}
        </h3>
        <p className={styles.intro}>{intro}</p>
      </header>

      {loading && <PanelSkeleton />}
      {error && <p className={styles.quiet}>{error}</p>}
      {ready && groups.length === 0 && <p className={styles.quiet}>{t("empty")}</p>}
      {ready &&
        groups.map((group) => (
          <RecommendationGroup
            key={group.kind === "project" ? "project" : group.frameworkId}
            group={group}
            links={links}
            adder={adder}
          />
        ))}

      {links && <BrowseLink href={links.catalog} label={t("browseAll")} />}
    </section>
  );
}
