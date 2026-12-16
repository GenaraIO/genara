"use client";

import { useState } from "react";
import Link from "next/link";
import { ArrowUpRight, Bot, ChevronDown, Undo2 } from "lucide-react";
import { Tooltip } from "@/components/ui";
import type { ActivityFeedEntry } from "@/features/project";
import { formatAbsoluteDateTime } from "@/utils/dateTime/time-formater";
import type { ActorView } from "../useHistoryFeed";
import ChangeDiff from "./ChangeDiff";
import RevertButton from "./RevertButton";
import { entityIcon } from "./historyPresentation";
import { changeSummary, changeTitle, formatClock, usableRevertPlan } from "./changePresentation";
import type { TypeNameResolver } from "./endpointDiffPresentation";
import { useT } from "@/i18n";
import styles from "./TimelineRow.module.scss";

interface TimelineRowProps {
  entry: ActivityFeedEntry;
  history: ActivityFeedEntry[];
  projectId: string;
  href: string;
  // The entity's own page; null once it is deleted.
  openHref: string | null;
  // An endpoint's service, needed to undo its creation.
  serviceId?: string;
  actor: ActorView;
  resolveTypeName: TypeNameResolver;
}

function ExpandedChange({
  entry,
  history,
  projectId,
  href,
  serviceId,
  resolveTypeName,
}: Omit<TimelineRowProps, "actor" | "openHref">) {
  const t = useT("history");
  const plan = usableRevertPlan(entry, history, serviceId);
  return (
    <div className={styles.expanded}>
      <ChangeDiff entry={entry} resolveTypeName={resolveTypeName} />
      <div className={styles.expandedFoot}>
        <span className={styles.expandedNote}>{plan.note}</span>
        <div className={styles.expandedActions}>
          {plan.kind !== "none" && (
            <RevertButton
              entry={entry}
              plan={plan}
              projectId={projectId}
              serviceId={serviceId}
              className={styles.revert}>
              <Undo2 size={12} />
              {plan.label}
            </RevertButton>
          )}
          <Link href={href} className={styles.openChange}>
            {t("row.openChange")}
          </Link>
        </div>
      </div>
    </div>
  );
}

export default function TimelineRow({
  entry,
  history,
  projectId,
  href,
  openHref,
  serviceId,
  actor,
  resolveTypeName,
}: TimelineRowProps) {
  const t = useT("history");
  const [open, setOpen] = useState(false);
  const Icon = entityIcon(entry.entityType);
  const title = changeTitle(entry);
  const summary = changeSummary(entry, resolveTypeName);
  // A variable key is code; an endpoint's name is prose and reads better in the body font.
  const isCode = entry.entityType === "ENVIRONMENT_VARIABLE";
  const sentence = `${title.kind} ${title.name} ${title.verb}${summary ? ` · ${summary}` : ""}`;

  return (
    <div className={`${styles.item} ${open ? styles.itemOpen : ""}`}>
      <div className={styles.line}>
        <button type="button" className={styles.row} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <time className={styles.time} dateTime={entry.createdAt} title={formatAbsoluteDateTime(entry.createdAt)}>
            {formatClock(entry.createdAt)}
          </time>
          <span className={styles.icon} aria-hidden>
            <Icon size={11} strokeWidth={2} />
          </span>
          <span className={styles.sentence} title={sentence}>
            {title.kind}{" "}
            <strong className={isCode ? styles.nameCode : styles.name}>{title.name}</strong> {title.verb}
            {summary && <span className={styles.summary}> · {summary}</span>}
          </span>
          <span className={styles.author}>
            <span className={styles.authorPerson}>
              <span className={styles.authorName}>{actor.isSelf ? t("row.you") : actor.label}</span>
            </span>
            {entry.personalAccessToken && (
              <Tooltip>
                <Tooltip.Trigger>
                  <span className={styles.machine} role="img" aria-label={t("row.token", { token: entry.personalAccessToken })}>
                    <Bot size={16} aria-hidden />
                  </span>
                </Tooltip.Trigger>
                <Tooltip.Content>
                  <span className={styles.machineTitle}>{t("row.token", { token: entry.personalAccessToken })}</span>
                  <span className={styles.machineHint}>{t("row.tokenHint")}</span>
                </Tooltip.Content>
              </Tooltip>
            )}
          </span>
          <ChevronDown size={14} className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`} aria-hidden />
        </button>
        <Link href={href} className={styles.view}>
          {t("row.view")}
        </Link>
        {openHref ? (
          <Link
            href={openHref}
            className={styles.open}
            aria-label={t("row.open", { kind: title.kind, kindLower: title.kind.toLowerCase(), name: title.name })}
            title={t("row.open", { kind: title.kind, kindLower: title.kind.toLowerCase(), name: title.name })}>
            <ArrowUpRight size={14} />
          </Link>
        ) : (
          <span className={styles.open} aria-hidden />
        )}
      </div>
      {open && (
        <ExpandedChange
          entry={entry}
          history={history}
          projectId={projectId}
          href={href}
          serviceId={serviceId}
          resolveTypeName={resolveTypeName}
        />
      )}
    </div>
  );
}
