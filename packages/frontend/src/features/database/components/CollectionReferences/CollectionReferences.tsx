"use client";

import { ArrowRight } from "lucide-react";
import { embeddedObjects, incomingReferences, outgoingReferences, useCollections, type ReferenceContext, type ReferenceRow } from "@/features/collection";
import { useTables } from "@/features/table";
import { errorText, translate, useT } from "@/i18n";
import type { ResourceResponse } from "@core/schemas/resource";
import { kindInfo, kindOf } from "../../kinds";
import styles from "./CollectionReferences.module.scss";

type Props = { projectId: string; database: ResourceResponse; databases: ResourceResponse[] };

function kindLabel(row: ReferenceRow): string {
  if (row.sameDatabase) return translate("database", "refs.same");
  return translate("database", "refs.logical", {
    kind: kindInfo(row.targetKind === "collection" ? "collection" : "relational").name,
  });
}

function ReferenceTable({ label, rows }: { label: string; rows: ReferenceRow[] }) {
  const t = useT("database");
  return (
    <div className={styles.table} role="table" aria-label={label}>
      <div className={styles.headRow} role="row">
        <span role="columnheader">{t("refs.from")}</span>
        <span role="columnheader" aria-label={t("refs.pointsAt")} />
        <span role="columnheader">{t("refs.to")}</span>
        <span role="columnheader">{t("refs.storedAs")}</span>
        <span role="columnheader">{t("refs.resolvedBy")}</span>
      </div>
      {rows.map((row) => (
        <div key={`${row.from}>${row.to}`} className={styles.row} role="row">
          <span role="cell" className={styles.mono} title={row.from}>
            {row.from}
          </span>
          <span role="cell" className={styles.arrow}>
            <ArrowRight size={13} aria-hidden="true" />
          </span>
          <span role="cell" className={styles.target}>
            <span className={styles.mono} title={row.to}>
              {row.to}
            </span>
            <span className={row.sameDatabase ? styles.same : styles.logical}>{kindLabel(row)}</span>
          </span>
          <span role="cell" className={styles.type}>
            {row.storedAs}
          </span>
          <span role="cell" className={styles.muted}>
            {row.sameDatabase && row.target.kind === "collection" ? t("refs.populate") : t("refs.lookup")}
          </span>
        </div>
      ))}
    </div>
  );
}

export default function CollectionReferences({ projectId, database, databases }: Props) {
  const t = useT("database");
  const collectionsQuery = useCollections(projectId);
  const { data: tables = [] } = useTables(projectId);
  if (collectionsQuery.isError) return <p className={styles.error}>{errorText("ERR_CLIENT_COLLECTION_LOAD_FAILED")}</p>;
  if (collectionsQuery.isLoading) return null;

  const collections = collectionsQuery.data ?? [];
  const context: ReferenceContext = {
    collections,
    tables: tables.map((table) => ({ id: table.id, name: table.name, databaseId: table.databaseId })),
    databases: databases.map((entry) => ({ id: entry.id, name: entry.name, kind: kindOf(entry) })),
  };
  const outgoing = outgoingReferences(database.id, collections, context);
  const incoming = incomingReferences(database.id, collections, context);
  const embedded = embeddedObjects(database.id, collections);

  return (
    <div className={styles.layout}>
      <div className={styles.main}>
        <h3 className={styles.section}>{t("refs.title", { count: outgoing.length })}</h3>
        {outgoing.length === 0 ? (
          <p className={styles.muted}>{t("refs.none")}</p>
        ) : (
          <ReferenceTable label={t("refs.label")} rows={outgoing} />
        )}
        {incoming.length > 0 && (
          <>
            <h3 className={styles.section}>{t("refs.incoming", { count: incoming.length })}</h3>
            <ReferenceTable label={t("refs.incomingLabel")} rows={incoming} />
          </>
        )}
        <p className={styles.callout}>{t("refs.callout")}</p>
      </div>
      <aside className={styles.side} aria-label={t("refs.embeddedLabel")}>
        <h3 className={styles.section}>{t("refs.embedded", { count: embedded.length })}</h3>
        {embedded.map((row) => (
          <div key={row.path} className={styles.embedded}>
            <span className={styles.mono}>{row.path}</span>
            <span className={styles.type}>{row.type}</span>
            <span className={styles.muted}>{t("refs.fields", { count: row.count })}</span>
          </div>
        ))}
        <p className={styles.muted}>{t("refs.switch")}</p>
      </aside>
    </div>
  );
}
