"use client";

import Link from "next/link";
import { errorText, useT } from "@/i18n";
import { formatTimeAgo } from "@/utils/dateTime/time-formater";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { describeChange } from "../../model";
import type { ServiceView } from "../../useServiceView";
import OverviewCard from "./OverviewCard";
import styles from "./OverviewTab.module.scss";
import shared from "../shared/shared.module.scss";

type Props = { view: ServiceView; projectRef: ProjectRef; limit: number };

function Entries({ view, limit }: Pick<Props, "view" | "limit">) {
  const t = useT("serviceDetail");
  if (view.activityError) return <p className={shared.quiet}>{errorText("ERR_CLIENT_HISTORY_LOAD_FAILED")}</p>;

  const entries = view.activity.slice(0, limit);
  if (entries.length === 0) return <p className={shared.quiet}>{t("recent.none")}</p>;

  return entries.map((entry) => (
    <div key={entry.id} className={styles.activityRow}>
      <span className={styles.activityText}>
        {view.actorName(entry.actorId)} {describeChange(entry, view.isViewer(entry.actorId))}
      </span>
      <span className={styles.activityMeta}>{formatTimeAgo(entry.createdAt)}</span>
    </div>
  ));
}

export default function RecentChangesCard({ view, projectRef, limit }: Props) {
  const t = useT("serviceDetail");
  return (
    <OverviewCard label={t("recent.title")} className={styles.cardFill}>
      <OverviewCard.Header title={t("recent.title")}>
        <Link href={ROUTES.projectHistory(projectRef)} className={shared.link}>
          {t("recent.history")}
        </Link>
      </OverviewCard.Header>
      <Entries view={view} limit={limit} />
    </OverviewCard>
  );
}
