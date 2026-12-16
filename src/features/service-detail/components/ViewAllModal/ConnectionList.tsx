"use client";

import type { Connection, DatabaseLink } from "../../useServiceView";
import { WorkflowLinks, type ServiceActions } from "../shared";
import { matchesConnection, matchesDatabase } from "./search";
import { useT } from "@/i18n";
import styles from "./ViewAllModal.module.scss";
import shared from "../shared/shared.module.scss";

type SectionProps = { label: string; arrow: string; items: Connection[]; actions: ServiceActions };

function Section({ label, arrow, items, actions }: SectionProps) {
  return (
    <>
      <div className={shared.modalSectionLabel}>
        {label} · {items.length}
      </div>
      {items.map(({ service, workflows }) => (
        <div
          key={service.id}
          className={`${styles.modalRow} ${styles.modalStaticRow} ${styles.modalDepGrid}`}>
          <button
            type="button"
            className={shared.connectionTarget}
            title={service.name}
            onClick={() => actions.openService(service.id)}>
            <span className={shared.connectionArrow}>{arrow}</span>
            <span className={shared.connectionName}>{service.name}</span>
          </button>
          <span className={shared.cellMuted}>
            <WorkflowLinks workflows={workflows} actions={actions} />
          </span>
        </div>
      ))}
    </>
  );
}

function ResourceSection({
  label,
  items,
  open,
  actions,
}: {
  label: string;
  items: DatabaseLink[];
  open: (id: string) => void;
  actions: ServiceActions;
}) {
  return (
    <>
      <div className={shared.modalSectionLabel}>
        {label} · {items.length}
      </div>
      {items.map(({ id, name, level, workflows }) => (
        <div
          key={id}
          className={`${styles.modalRow} ${styles.modalStaticRow} ${styles.modalDepGrid}`}>
          <button
            type="button"
            className={shared.connectionTarget}
            title={name}
            onClick={() => open(id)}>
            <span className={shared.connectionArrow}>{level === "readwrite" ? "⇄" : "→"}</span>
            <span className={shared.connectionName}>{name}</span>
          </button>
          <span className={shared.cellMuted}>
            <WorkflowLinks workflows={workflows} actions={actions} />
          </span>
        </div>
      ))}
    </>
  );
}

type Props = {
  uses: Connection[];
  usedBy: Connection[];
  databases: DatabaseLink[];
  query: string;
  actions: ServiceActions;
};

export default function ConnectionList({
  uses,
  usedBy,
  databases,
  query,
  actions,
}: Props) {
  const t = useT("serviceDetail");
  const matching = (items: Connection[]) =>
    items.filter((entry) => matchesConnection(entry, query));
  const matchingDatabases = databases.filter((entry) => matchesDatabase(entry, query));

  return (
    <div className={styles.modalList}>
      <Section label={t("connections.uses")} arrow="→" items={matching(uses)} actions={actions} />
      <Section
        label={t("connections.usedBy")}
        arrow="←"
        items={matching(usedBy)}
        actions={actions}
      />
      {databases.length > 0 && (
        <ResourceSection
          label={t("connections.databases")}
          items={matchingDatabases}
          open={actions.openDatabase}
          actions={actions}
        />
      )}
    </div>
  );
}
