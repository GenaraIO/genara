"use client";

import { useState } from "react";
import Link from "next/link";
import type { ActivityFeedEntry } from "@/features/project";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { formatRelativeTime } from "@/utils/dateTime/time-formater";
import { errorText, useT } from "@/i18n";
import {
  describeEntry,
  describeGroup,
  tagFor,
  type ActivityGroup,
  type ActivitySentence,
} from "../../overview";
import OverviewCard from "./OverviewCard";
import styles from "./ProjectOverview.module.scss";

export type ActorView = { label: string; isSelf: boolean };

type Props = {
  groups: ActivityGroup[];
  todayCount: number;
  isError: boolean;
  projectRef: ProjectRef;
  actorOf: (actorId: string | null) => ActorView;
  serviceNameOf: (entry: ActivityFeedEntry) => string | undefined;
};

const Sentence = ({ sentence }: { sentence: ActivitySentence }) => (
  <>
    {sentence.verb}
    {sentence.subject && (
      <>
        {" "}
        <span className={styles.subject}>{sentence.subject}</span>
      </>
    )}
    {sentence.suffix && ` ${sentence.suffix}`}
  </>
);

function ActivityItem({
  group,
  actor,
  serviceNameOf,
}: {
  group: ActivityGroup;
  actor: ActorView;
  serviceNameOf: Props["serviceNameOf"];
}) {
  const t = useT("overview");
  const [open, setOpen] = useState(false);
  const sentence = describeGroup(group, serviceNameOf, actor.isSelf);
  const count = group.entries.length;

  return (
    <li className={styles.activity}>
      <div className={styles.activityRow}>
        <span className={styles.sentence}>
          <span className={styles.actor}>{actor.isSelf ? t("activity.you") : actor.label}</span>{" "}
          <Sentence sentence={sentence} />
        </span>
        <span className={styles.activityMeta}>
          <span className={styles.tag}>{tagFor(group, serviceNameOf)}</span>
          <span className={styles.time}>{formatRelativeTime(group.createdAt)}</span>
        </span>
      </div>
      {count > 1 && (
        <button
          type="button"
          className={styles.groupToggle}
          aria-expanded={open}
          onClick={() => setOpen((value) => !value)}>
          {open ? t("activity.hide") : t("activity.show", { count })}
        </button>
      )}
      {open && (
        <ul className={styles.groupEntries}>
          {group.entries.map((entry) => (
            <li key={entry.id} className={styles.groupEntry}>
              <Sentence sentence={describeEntry(entry, actor.isSelf)} />
            </li>
          ))}
        </ul>
      )}
    </li>
  );
}

export default function ActivityCard({
  groups,
  todayCount,
  isError,
  projectRef,
  actorOf,
  serviceNameOf,
}: Props) {
  const t = useT("overview");
  return (
    <OverviewCard label={t("activity.title")}>
      <OverviewCard.Header
        title={t("activity.title")}
        count={todayCount > 0 ? t("activity.today", { count: todayCount }) : undefined}>
        <Link href={ROUTES.projectHistory(projectRef)} className={styles.cardAction}>
          {t("activity.history")}
        </Link>
      </OverviewCard.Header>

      {isError ? (
        <p className={styles.quiet}>{errorText("ERR_CLIENT_HISTORY_LOAD_FAILED")}</p>
      ) : groups.length === 0 ? (
        <OverviewCard.Empty
          title={t("activity.emptyTitle")}
          text={t("activity.emptyText")}
        />
      ) : (
        <ul className={styles.groupList}>
          {groups.map((group) => (
            <ActivityItem
              key={group.id}
              group={group}
              actor={actorOf(group.actorId)}
              serviceNameOf={serviceNameOf}
            />
          ))}
        </ul>
      )}
    </OverviewCard>
  );
}
