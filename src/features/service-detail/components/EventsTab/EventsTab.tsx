"use client";

import Link from "next/link";
import { Zap, Plus } from "lucide-react";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { subscribersLabel } from "../../model";
import type { ServiceView } from "../../useServiceView";
import { EmptyTab } from "../shared";
import type { ServiceActions } from "../shared";
import { useT } from "@/i18n";
import styles from "./EventsTab.module.scss";
import shared from "../shared/shared.module.scss";

type Props = { view: ServiceView; projectRef: ProjectRef; actions: ServiceActions };

export default function EventsTab({ view, projectRef, actions }: Props) {
  const t = useT("serviceDetail");
  if (view.events.length === 0) {
    return (
      <EmptyTab
        icon={<Zap size={20} strokeWidth={1.6} />}
        title={t("eventsTab.emptyTitle")}
        text={t("eventsTab.emptyText")}
        example={t("eventsTab.example")}>
        <button type="button" className={shared.buttonPrimary} onClick={actions.newEvent}>
          <Plus size={12} strokeWidth={2.2} />
          {t("eventsTab.new")}
        </button>
        <Link href={ROUTES.projectWorkflows(projectRef)} className={shared.button}>
          {t("eventsTab.emit")}
        </Link>
      </EmptyTab>
    );
  }

  return (
    <div className={shared.tableCard} role="table" aria-label={t("eventsTab.table")}>
      <div className={`${shared.tableHead} ${styles.eventGrid}`} role="row">
        <span role="columnheader">{t("eventsTab.event")}</span>
        <span role="columnheader">{t("eventsTab.payload")}</span>
        <span role="columnheader">{t("eventsTab.emittedBy")}</span>
        <span role="columnheader" className={shared.alignRight}>
          {t("eventsTab.subscribers")}
        </span>
      </div>
      {view.events.map((row) => (
        <button
          key={row.event.id}
          type="button"
          role="row"
          className={`${shared.tableRow} ${styles.eventGrid}`}
          title={row.event.name}
          onClick={() => actions.openEvent(row.event)}>
          <span className={shared.monoName}>{row.event.name}</span>
          <span className={shared.cellMono}>{row.payload}</span>
          <span className={shared.cellMonoMuted}>{row.emittedBy.join(", ")}</span>
          <span className={`${row.subscribers ? shared.cellMuted : shared.cellDim} ${shared.alignRight}`}>
            {subscribersLabel(row.subscribers)}
          </span>
        </button>
      ))}
    </div>
  );
}
