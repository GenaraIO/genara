"use client";

import Link from "next/link";
import { Plus } from "lucide-react";
import { unstoredDataTypes, type CollectionResponse } from "@/features/collection";
import { toSqlName } from "@/features/table";
import type { DataTypeResponse } from "@core/schemas/data-type";
import type { ResourceResponse } from "@core/schemas/resource";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { useT } from "@/i18n";
import styles from "./EmptyCollections.module.scss";

type Props = {
  projectRef: ProjectRef;
  database: ResourceResponse;
  dataTypes: DataTypeResponse[];
  collections: CollectionResponse[];
  tables: { id: string; name: string; databaseId: string }[];
  onBlank: () => void;
  onFromDataTypes: (dataTypeId?: string) => void;
};

const MAX_SUGGESTIONS = 6;

export default function EmptyCollections({ projectRef, database, dataTypes, collections, tables, onBlank, onFromDataTypes }: Props) {
  const t = useT("database");
  const suggestions = unstoredDataTypes({ dataTypes, collections, tables, toTableName: toSqlName }).slice(0, MAX_SUGGESTIONS);
  return (
    <div className={styles.empty}>
      <div className={styles.intro}>
        <h2 className={styles.title}>{t("collections.title")}</h2>
        <p className={styles.lede}>{t("collections.lede")}</p>
      </div>

      <div className={styles.starts}>
        <section className={styles.start} aria-labelledby="start-from-types">
          <div className={styles.startText}>
            <h3 id="start-from-types" className={styles.startTitle}>
              {t("collections.fromTypes")}
            </h3>
            <p className={styles.text}>{t("collections.fromTypesText")}</p>
            {suggestions.length > 0 && (
              <div className={styles.suggestions}>
                <span className={styles.suggestionsLabel}>{t("collections.notStored")}</span>
                {suggestions.map((dataType) => (
                  <button key={dataType.id} type="button" className="secondary-button small-button" onClick={() => onFromDataTypes(dataType.id)}>
                    {dataType.name}
                  </button>
                ))}
              </div>
            )}
          </div>
          <button type="button" className="cta-button medium-button" onClick={() => onFromDataTypes()}>
            {t("collections.pick")}
          </button>
        </section>

        <section className={styles.start} aria-labelledby="start-blank">
          <div className={styles.startText}>
            <h3 id="start-blank" className={styles.startTitle}>
              {t("collections.blank")}
            </h3>
            <p className={styles.text}>
              {t.rich("collections.blankText", { code: (chunks) => <code>{chunks}</code> })}
            </p>
          </div>
          <button type="button" className="secondary-button medium-button" onClick={onBlank}>
            <Plus size={14} strokeWidth={2.2} />
            {t("collections.new")}
          </button>
        </section>
      </div>

      {database.access.length === 0 && (
        <div className={styles.nobody}>
          <p className={styles.text}>
            {t.rich(
              "collections.nobody",
              { strong: (chunks) => <strong>{chunks}</strong> },
              { name: database.name },
            )}
          </p>
          <Link className={styles.link} href={ROUTES.projectWorkflows(projectRef)}>
            {t("collections.openWorkflows")}
          </Link>
        </div>
      )}
    </div>
  );
}
