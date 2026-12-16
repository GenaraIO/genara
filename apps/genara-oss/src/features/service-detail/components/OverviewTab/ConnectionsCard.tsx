"use client";

import type { Connection, DatabaseLink } from "../../useServiceView";
import { WorkflowLinks, type ServiceActions } from "../shared";
import OverviewCard from "./OverviewCard";
import { useT } from "@/i18n";
import styles from "./OverviewTab.module.scss";
import shared from "../shared/shared.module.scss";

export const USES_PREVIEW = 3;
export const USED_BY_PREVIEW = 2;
export const DATABASES_PREVIEW = 2;

type ListProps = { label: string; arrow: string; items: Connection[]; limit: number; actions: ServiceActions };

function ConnectionList({ label, arrow, items, limit, actions }: ListProps) {
  const t = useT("serviceDetail");
  return (
    <>
      <div className={shared.connectionLabel}>
        {label} · {items.length}
      </div>
      {items.slice(0, limit).map(({ service, workflows }) => (
        <div key={service.id} className={styles.connectionRow}>
          <button
            type="button"
            className={shared.connectionTarget}
            title={service.name}
            onClick={() => actions.openService(service.id)}>
            <span className={shared.connectionArrow}>{arrow}</span>
            <span className={shared.connectionName}>{service.name}</span>
          </button>
          <span className={styles.connectionWhat}>
            <WorkflowLinks workflows={workflows} actions={actions} />
          </span>
        </div>
      ))}
      {items.length > limit && (
        <button type="button" className={styles.connectionMore} onClick={() => actions.openModal("deps")}>
          {t("connections.more", { count: items.length - limit })}
        </button>
      )}
    </>
  );
}

type ResourceProps = { label: string; items: DatabaseLink[]; open: (id: string) => void; actions: ServiceActions };

function ResourceRows({ label, items, open, actions }: ResourceProps) {
  const t = useT("serviceDetail");
  return (
    <>
      <div className={shared.connectionLabel}>
        {label} · {items.length}
      </div>
      {items.slice(0, DATABASES_PREVIEW).map(({ id, name, level, workflows }) => (
        <div key={id} className={styles.connectionRow}>
          <button
            type="button"
            className={shared.connectionTarget}
            title={name}
            onClick={() => open(id)}>
            <span className={shared.connectionArrow}>{level === "readwrite" ? "⇄" : "→"}</span>
            <span className={shared.connectionName}>{name}</span>
          </button>
          <span className={styles.connectionWhat}>
            <WorkflowLinks workflows={workflows} actions={actions} />
          </span>
        </div>
      ))}
      {items.length > DATABASES_PREVIEW && (
        <button type="button" className={styles.connectionMore} onClick={() => actions.openModal("deps")}>
          {t("connections.more", { count: items.length - DATABASES_PREVIEW })}
        </button>
      )}
    </>
  );
}

type Props = {
  uses: Connection[];
  usedBy: Connection[];
  databases: DatabaseLink[];
  actions: ServiceActions;
};

export default function ConnectionsCard({ uses, usedBy, databases, actions }: Props) {
  const t = useT("serviceDetail");
  return (
    <OverviewCard label={t("connections.title")}>
      <OverviewCard.Header title={t("connections.title")}>
        <OverviewCard.ViewAll onClick={() => actions.openModal("deps")} />
      </OverviewCard.Header>
      <ConnectionList label={t("connections.uses")} arrow="→" items={uses} limit={USES_PREVIEW} actions={actions} />
      <ConnectionList label={t("connections.usedBy")} arrow="←" items={usedBy} limit={USED_BY_PREVIEW} actions={actions} />
      {databases.length > 0 && (
        <ResourceRows label={t("connections.databases")} items={databases} open={actions.openDatabase} actions={actions} />
      )}
      <div className={styles.connectionEnd} />
    </OverviewCard>
  );
}
