"use client";

import type { EventRow } from "../../model";
import type { ServiceActions } from "../shared";
import OverviewCard from "./OverviewCard";
import { useT } from "@/i18n";
import styles from "./OverviewTab.module.scss";
import shared from "../shared/shared.module.scss";

const PREVIEW = 5;

type Props = { events: EventRow[]; actions: ServiceActions };

export default function EventsCard({ events, actions }: Props) {
  const t = useT("serviceDetail");
  const showAll = () => actions.openModal("events");

  return (
    <OverviewCard label={t("events.title")}>
      <OverviewCard.Header title={t("events.title")} count={events.length}>
        <OverviewCard.ViewAll onClick={showAll} />
      </OverviewCard.Header>
      {events.length === 0 && <p className={shared.quiet}>{t("events.none")}</p>}
      {events.slice(0, PREVIEW).map((row) => (
        <button
          key={row.event.id}
          type="button"
          className={styles.previewRow}
          title={row.event.name}
          onClick={() => actions.openEvent(row.event)}>
          <span className={`${shared.monoName} ${styles.previewName}`}>{row.event.name}</span>
          <span className={row.subscribers ? styles.previewSide : styles.previewSideDim}>{t("events.subs", { count: row.subscribers })}
          </span>
        </button>
      ))}
      {events.length > PREVIEW && <OverviewCard.ShowAll label={t("events.showAll", { count: events.length })} onClick={showAll} />}
    </OverviewCard>
  );
}
