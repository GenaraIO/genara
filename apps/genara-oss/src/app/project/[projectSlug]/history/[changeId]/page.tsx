"use client";

import { use, useMemo } from "react";
import Link from "next/link";
import { ArrowUpRight, Undo2 } from "lucide-react";
import { useProjectAddress } from "@/features/project";
import type { ActivityFeedEntry } from "@/features/project";
import { ENTITY_TAGS } from "@/features/project-overview";
import { errorText, useT } from "@/i18n";
import { localizeChangeSentence } from "@/utils/changeSentence";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { formatAbsoluteDateTime, formatDayLabel, formatRelativeTime } from "@/utils/dateTime/time-formater";
import ChangeDiff from "../ui/ChangeDiff";
import RevertButton from "../ui/RevertButton";
import { capitalize, changeTitle, formatClock, usableRevertPlan } from "../ui/changePresentation";
import { actionVerb, entityKindLabel } from "../ui/historyPresentation";
import { useEntityLinks } from "../useEntityLinks";
import { useHistoryFeed, type ActorView } from "../useHistoryFeed";
import shared from "../shared.module.scss";
import styles from "./page.module.scss";

interface PageProps {
  params: Promise<{ projectSlug: string; changeId: string }>;
}

const EARLIER_SHOWN = 5;

function DetailRow({ label, value, mono = false }: { label: string; value: string; mono?: boolean }) {
  return (
    <div className={styles.detailRow}>
      <span className={styles.detailLabel}>{label}</span>
      <span className={mono ? styles.detailValueMono : styles.detailValue}>{value}</span>
    </div>
  );
}

function EarlierChanges({
  entries,
  projectRef,
  actorOf,
}: {
  entries: ActivityFeedEntry[];
  projectRef: ProjectRef;
  actorOf: (actorId: string | null) => ActorView;
}) {
  const t = useT("history");
  if (entries.length === 0) return <span className={styles.muted}>{t("detail.noEarlier")}</span>;
  return (
    <div className={styles.earlier}>
      {entries.map((earlier) => (
        <Link key={earlier.id} href={ROUTES.projectHistoryChange(projectRef, earlier.id)} className={styles.earlierItem}>
          <span className={styles.earlierTitle}>
            {capitalize(actionVerb(earlier.action))} · v{earlier.version}
          </span>
          <span className={styles.earlierMeta}>
            {actorOf(earlier.actorId).label} · {formatRelativeTime(earlier.createdAt)}
          </span>
        </Link>
      ))}
    </div>
  );
}

export default function HistoryChangePage({ params }: PageProps) {
  const { projectSlug, changeId } = use(params);
  const t = useT("history");
  const tCommon = useT("common");
  const { ref } = useProjectAddress(projectSlug);
  const { projectId, entries, isLoading, isError, actorOf, resolveTypeName } = useHistoryFeed();

  const id = decodeURIComponent(changeId);
  const entry = entries.find((candidate) => candidate.id === id);

  const { hrefOf, serviceIdOf } = useEntityLinks(projectId, ref, entries);
  const endpointServiceId = entry?.entityType === "ENDPOINT" ? serviceIdOf(entry.entityId) : undefined;

  const earlier = useMemo(
    () =>
      entry
        ? entries
            .filter(
              (other) =>
                other.entityType === entry.entityType &&
                other.entityId === entry.entityId &&
                other.version < entry.version,
            )
            .slice(0, EARLIER_SHOWN)
        : [],
    [entries, entry],
  );

  const breadcrumb = (current: string) => (
    <nav className={shared.breadcrumb} aria-label={t("detail.breadcrumb")}>
      <Link href={ROUTES.projectHistory(ref)}>{t("page.title")}</Link>
      <span className={shared.breadcrumbSeparator}>/</span>
      <span className={shared.breadcrumbCurrent}>{current}</span>
    </nav>
  );

  if (isLoading) return <div className={shared.container}><p className={shared.state}>{tCommon("loading")}</p></div>;
  if (isError)
    return (
      <div className={shared.container}>
        <p className={shared.stateError}>{errorText("ERR_CLIENT_HISTORY_LOAD_FAILED")}</p>
      </div>
    );
  if (!entry)
    return (
      <div className={shared.container}>
        {breadcrumb(t("detail.change"))}
        <p className={shared.state}>{t("detail.notLoaded")}</p>
      </div>
    );

  const title = changeTitle(entry);
  const actor = actorOf(entry.actorId);
  const href = hrefOf(entry);
  const plan = usableRevertPlan(entry, entries, endpointServiceId);
  const kindLabel = entityKindLabel(entry.entityType);
  const dayText = capitalize(formatDayLabel(entry.createdAt).label.toLowerCase());

  return (
    <div className={shared.container}>
      <div className={styles.top}>
        {breadcrumb(`${dayText} ${formatClock(entry.createdAt)}`)}
        <div className={shared.header}>
          <div className={shared.heading}>
            <h1 className={styles.title}>
              {title.kind} {title.name} {title.verb}
            </h1>
            <span className={styles.meta}>
              {actor.isSelf ? t("row.you") : actor.label}
              <span className={styles.metaDot}>·</span>
              {formatAbsoluteDateTime(entry.createdAt)}
              <span className={styles.metaDot}>·</span>
              <span className={styles.metaMono}>
                {entry.personalAccessToken
                  ? t("detail.token", { name: entry.personalAccessToken })
                  : t("detail.webApp")}
              </span>
            </span>
          </div>
          <div className={styles.actions}>
            {href && (
              <Link href={href} className={shared.secondaryButton}>
                {t("detail.open", { kind: kindLabel })}
                <ArrowUpRight size={13} />
              </Link>
            )}
            {plan.kind !== "none" && (
              <RevertButton
                entry={entry}
                plan={plan}
                projectId={projectId}
                serviceId={endpointServiceId}
                className={shared.secondaryButton}>
                <Undo2 size={13} />
                {plan.label}
              </RevertButton>
            )}
          </div>
        </div>
      </div>

      <div className={styles.layout}>
        <section className={styles.main}>
          <span className={shared.sectionLabel}>{t("detail.diff")}</span>
          <ChangeDiff entry={entry} resolveTypeName={resolveTypeName} />
        </section>

        <aside className={styles.side}>
          <section className={styles.sideSection}>
            <span className={shared.sectionLabel}>{t("detail.details")}</span>
            <DetailRow label={t("detail.area")} value={ENTITY_TAGS[entry.entityType] ?? kindLabel} />
            <DetailRow label={t("detail.action")} value={actionVerb(entry.action)} />
            <DetailRow label={t("detail.version")} value={`v${entry.version}`} mono />
            {entry.description && (
              <p className={styles.description}>
                {localizeChangeSentence(entry.description) ?? entry.description}
              </p>
            )}
          </section>

          <section className={styles.sideSection}>
            <span className={shared.sectionLabel}>{t("detail.sameEarlier", { kind: kindLabel })}</span>
            <EarlierChanges entries={earlier} projectRef={ref} actorOf={actorOf} />
          </section>

          <div className={styles.revertBox}>
            <span className={styles.revertNote}>{plan.note}</span>
            {plan.kind !== "none" && (
              <RevertButton
                entry={entry}
                plan={plan}
                projectId={projectId}
                serviceId={endpointServiceId}
                className={styles.revertLink}
              />
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
