"use client";

import Link from "next/link";
import { TriangleAlert, X } from "lucide-react";
import type { ConnectionResponse } from "@core/schemas/connection";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import RefChip from "../RefChip";
import styles from "./ConnectionList.module.scss";

type Props = {
  connections: ConnectionResponse[];
  projectRef: ProjectRef;
  emptyText?: string;
  onRemove?: (connection: ConnectionResponse) => void;
};

/** Connections as rows: from → to, the access into a database, the flows that draw each; one no flow draws is a warning. */
export default function ConnectionList({ connections, projectRef, emptyText, onRemove }: Props) {
  const t = useT("connection");
  if (connections.length === 0) return <p className={styles.empty}>{emptyText ?? t("list.empty")}</p>;
  return (
    <ul className={styles.list} aria-label={t("list.label")}>
      {connections.map((connection) => (
        <li key={connection.id} className={`${styles.row} ${connection.flows.length === 0 ? styles.rowUnflowed : ""}`}>
          <RefChip end={connection.from} />
          <span className={styles.arrow} aria-hidden>
            →
          </span>
          <RefChip end={connection.to} />
          <span className={styles.meta}>
            {connection.access ? <span className={styles.access}>{t(`access.${connection.access}`)}</span> : null}
            {connection.flows.length === 0 ? (
              <span className={styles.warning} title={t("list.unflowedHint")}>
                <TriangleAlert size={12} />
                {t("list.unflowed")}
              </span>
            ) : (
              connection.flows.map((flow) => (
                <Link key={flow.id} className={styles.flow} href={ROUTES.projectFlow(projectRef, flow.id)}>
                  {flow.name}
                </Link>
              ))
            )}
          </span>
          {onRemove ? (
            <button type="button" className={styles.remove} aria-label={t("list.remove")} title={t("list.remove")} onClick={() => onRemove(connection)}>
              <X size={14} />
            </button>
          ) : (
            <span />
          )}
        </li>
      ))}
    </ul>
  );
}
