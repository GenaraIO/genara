"use client";

import { useState } from "react";
import Link from "next/link";
import { Check, Plus } from "lucide-react";
import { PluginIcon, readLanguage, type FrameworkOption, type PluginCatalogStatus } from "@/features/plugin";
import { useT } from "@/i18n";
import styles from "./FrameworkPicker.module.scss";
import { listUpcomingFrameworks, type UpcomingFramework } from "./upcomingFrameworks";

interface Props {
  frameworks: FrameworkOption[];
  selected: string | undefined;
  // Picking one of these would leave a project-wide plugin on this service.
  blocked: string[];
  status: PluginCatalogStatus;
  disabled?: boolean;
  // Absent outside a project route; the catalog card then carries no link.
  buildPluginHref?: () => string;
  onChange: (frameworkId: string) => void;
}

const ALL = "all";

export default function FrameworkPicker({
  frameworks,
  selected,
  blocked,
  status,
  disabled = false,
  buildPluginHref,
  onChange,
}: Props) {
  const t = useT("service");
  const [language, setLanguage] = useState(ALL);
  const upcoming = listUpcomingFrameworks(frameworks);
  const everything = [...frameworks, ...upcoming];
  const languages = [...new Set(everything.flatMap((f) => (f.language ? [f.language] : [])))];
  const matchesLanguage = (f: { language?: string }) => language === ALL || f.language === language;

  return (
    <section className={styles.section}>
      <div className={styles.heading}>
        <p className={styles.title}>{t("framework.title")}</p>
        <p className={styles.subtitle}>{t("framework.subtitle")}</p>
      </div>

      {status !== "ready" && (
        <p className={styles.empty}>
          {status === "loading" ? t("framework.loading") : t("framework.unavailable")}
        </p>
      )}

      {status === "ready" && languages.length > 1 && (
        <div role="group" aria-label={t("framework.filterLabel")} className={styles.filters}>
          <FilterChip
            label={t("framework.filterAll")}
            count={everything.length}
            isActive={language === ALL}
            onClick={() => setLanguage(ALL)}
          />
          {languages.map((id) => (
            <FilterChip
              key={id}
              label={readLanguage(id).label}
              color={readLanguage(id).color}
              count={everything.filter((f) => f.language === id).length}
              isActive={language === id}
              onClick={() => setLanguage(id)}
            />
          ))}
        </div>
      )}

      {status === "ready" && (
        <div className={styles.grid}>
          {frameworks.filter(matchesLanguage).map((framework) => (
            <FrameworkCard
              key={framework.id}
              framework={framework}
              isSelected={framework.id === selected}
              isBlocked={blocked.includes(framework.id)}
              disabled={disabled}
              onPick={() => onChange(framework.id)}
            />
          ))}
          {upcoming.filter(matchesLanguage).map((framework) => (
            <UpcomingFrameworkCard key={framework.id} framework={framework} />
          ))}
          <MissingFrameworkCard href={buildPluginHref?.()} />
        </div>
      )}
    </section>
  );
}

function FilterChip({
  label,
  color,
  count,
  isActive,
  onClick,
}: {
  label: string;
  color?: string;
  count: number;
  isActive: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      aria-pressed={isActive}
      className={`${styles.chip} ${isActive ? styles.chipActive : ""}`}
      onClick={onClick}>
      {color && <span className={styles.dot} style={{ background: color }} aria-hidden="true" />}
      {label}
      <span className={styles.chipCount}>{count}</span>
    </button>
  );
}

function RuntimeTags({ framework }: { framework: Pick<FrameworkOption, "language" | "toolchain"> }) {
  if (!framework.language) return <span />;
  const language = readLanguage(framework.language);
  return (
    <span className={styles.tags}>
      <span className={styles.languageTag}>
        <span className={styles.dot} style={{ background: language.color }} aria-hidden="true" />
        {language.label}
      </span>
      {framework.toolchain && <span className={styles.runtimeTag}>{framework.toolchain}</span>}
    </span>
  );
}

function FrameworkCard({
  framework,
  isSelected,
  isBlocked,
  disabled,
  onPick,
}: {
  framework: FrameworkOption;
  isSelected: boolean;
  isBlocked: boolean;
  disabled: boolean;
  onPick: () => void;
}) {
  const t = useT("service");
  return (
    <button
      type="button"
      aria-pressed={isSelected}
      disabled={disabled || (isBlocked && !isSelected)}
      title={isBlocked && !isSelected ? t("framework.blocked") : undefined}
      className={`${styles.card} ${styles.cardPickable} ${isSelected ? styles.cardSelected : ""}`}
      onClick={onPick}>
      <span className={styles.cardTop}>
        <PluginIcon pluginId={framework.id} size={26} tinted icons={framework.icons} />
        {isSelected && (
          <span className={styles.selectedBadge}>
            <span className={styles.selectedCheck} aria-hidden="true">
              <Check size={11} strokeWidth={3} />
            </span>
            {t("framework.selected")}
          </span>
        )}
      </span>
      <span className={styles.cardText}>
        <span className={styles.cardName}>{framework.name}</span>
        <span className={styles.cardDescription} title={framework.description}>
          {framework.description}
        </span>
      </span>
      <span className={styles.cardFooter}>
        <RuntimeTags framework={framework} />
        <FrameworkState isBlocked={isBlocked && !isSelected} isInstalled={framework.enabled} />
      </span>
    </button>
  );
}

function FrameworkState({ isBlocked, isInstalled }: { isBlocked: boolean; isInstalled: boolean }) {
  const t = useT("service");
  if (isBlocked) return <span className={styles.mutedState}>{t("framework.blockedShort")}</span>;
  if (!isInstalled) return <span className={styles.mutedState}>{t("framework.installsOnCreate")}</span>;
  return <span className={styles.availableState}>{t("framework.available")}</span>;
}

function UpcomingFrameworkCard({ framework }: { framework: UpcomingFramework }) {
  const t = useT("service");
  const description = t(framework.description);
  return (
    <div aria-disabled="true" className={`${styles.card} ${styles.cardUpcoming}`}>
      <span className={styles.cardTop}>
        <span className={styles.dimmed}>
          <PluginIcon pluginId={framework.id} size={26} tinted icons={framework.icons} />
        </span>
        <span className={styles.stateBadge}>{t("framework.comingSoon")}</span>
      </span>
      <span className={`${styles.cardText} ${styles.dimmed}`}>
        <span className={styles.cardName}>{framework.name}</span>
        <span className={styles.cardDescription} title={description}>
          {description}
        </span>
      </span>
      <span className={`${styles.cardFooter} ${styles.dimmed}`}>
        <RuntimeTags framework={framework} />
      </span>
    </div>
  );
}

function MissingFrameworkCard({ href }: { href?: string }) {
  const t = useT("service");
  const body = (
    <>
      <span className={styles.missingIcon} aria-hidden="true">
        <Plus size={20} />
      </span>
      <span className={styles.missingTitle}>{t("framework.missingTitle")}</span>
      <span className={styles.missingText}>{t("framework.missingText")}</span>
      {href && <span className={styles.cardLink}>{t("framework.browse")}</span>}
    </>
  );
  return href ? (
    <Link href={href} className={styles.missing}>
      {body}
    </Link>
  ) : (
    <div className={styles.missing}>{body}</div>
  );
}
