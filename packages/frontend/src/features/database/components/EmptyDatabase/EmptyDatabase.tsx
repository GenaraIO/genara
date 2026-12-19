"use client";

import { useState } from "react";
import Link from "next/link";
import { Plus } from "lucide-react";
import { Checkbox } from "@/components/ui";
import { listLinkUpdates, listTablesFor, orderWithTargets, tableFromDataType, unstoredDataTypes, useTableMutations, type TableResponse } from "@/features/table";
import type { DataTypeResponse } from "@core/schemas/data-type";
import type { EnumResponse } from "@core/schemas/enum";
import type { ResourceResponse } from "@core/schemas/resource";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { useT } from "@/i18n";
import styles from "./EmptyDatabase.module.scss";

type Props = {
  projectId: string;
  projectRef: ProjectRef;
  database: ResourceResponse;
  tables: TableResponse[];
  dataTypes: DataTypeResponse[];
  enums?: EnumResponse[];
  onBlank: () => void;
  onPickType: () => void;
  onCreated: (table: TableResponse) => void;
};

const SUGGESTIONS = 5;
const NO_ENUMS: EnumResponse[] = [];

export default function EmptyDatabase({ projectId, projectRef, database, tables, dataTypes, enums = NO_ENUMS, onBlank, onPickType, onCreated }: Props) {
  const t = useT("database");
  const tCommon = useT("common");
  const { create, replace } = useTableMutations(projectId);
  const [selected, setSelected] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const unstored = unstoredDataTypes(dataTypes, tables);
  const suggestions = unstored.slice(0, SUGGESTIONS);
  const remaining = unstored.length - suggestions.length;

  const toggle = (id: string) => setSelected((current) => (current.includes(id) ? current.filter((each) => each !== id) : [...current, id]));

  // One after another, targets first: each new name and each reference must see the tables created just before it.
  const createTables = async () => {
    setBusy(true);
    const created: TableResponse[] = [];
    const picked = suggestions.filter((each) => selected.includes(each.id));
    const mains = new Map<string, TableResponse>();
    try {
      for (const dataType of orderWithTargets(picked, dataTypes, tables).ordered) {
        const existing = [...tables, ...created];
        const table = await create.mutateAsync({ ...tableFromDataType(dataType, database.id, existing, dataTypes, enums), databaseId: database.id });
        created.push(table);
        mains.set(dataType.id, table);
        for (const extra of listTablesFor(table, dataType, [...existing, table], dataTypes)) created.push(await create.mutateAsync(extra));
      }
      const linkable = [...mains.entries()].flatMap(([id, table]) => {
        const dataType = dataTypes.find((each) => each.id === id);
        return dataType ? [{ table, dataType }] : [];
      });
      for (const update of listLinkUpdates(linkable, dataTypes, [...tables, ...created])) await replace.mutateAsync(update);
      toast.success(
        created.length === 1
          ? t("empty.oneCreated", { name: created[0]!.name })
          : t("empty.manyCreated", { count: created.length }),
      );
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_TABLE_SAVE_FAILED"));
    } finally {
      setBusy(false);
    }
    const first = picked.map((each) => mains.get(each.id)).find(Boolean) ?? created[0];
    if (first) onCreated(first);
  };

  return (
    <div className={styles.empty}>
      <div className={styles.intro}>
        <h2 className={styles.title}>{t("empty.title")}</h2>
        <p className={styles.lede}>{t("empty.lede")}</p>
      </div>

      <div className={styles.starts}>
        <section className={styles.card} aria-labelledby="start-from-types">
          <div className={styles.cardHead}>
            <h3 id="start-from-types" className={styles.cardTitle}>
              {t("empty.fromTypes")}
            </h3>
            <span className={styles.recommended}>{t("empty.recommended")}</span>
          </div>
          {suggestions.length === 0 ? (
            <>
              <p className={styles.cardText}>{t("empty.allStored")}</p>
              <button type="button" className={`secondary-button medium-button ${styles.createButton}`} onClick={onPickType}>
                {t("empty.choose")}
              </button>
            </>
          ) : (
            <>
              <p className={styles.cardText}>{t("empty.noTableYet")}</p>
              <ul className={styles.options}>
                {suggestions.map((dataType) => (
                  <li key={dataType.id}>
                    <Checkbox className={selected.includes(dataType.id) ? styles.optionChecked : styles.option}>
                      <Checkbox.Input aria-label={dataType.name} checked={selected.includes(dataType.id)} onChange={() => toggle(dataType.id)} />
                      <Checkbox.Indicator />
                      <Checkbox.Label className={styles.optionLabel}>
                        <span className={styles.optionName} title={dataType.name}>
                          {dataType.name}
                        </span>
                        <span className={styles.optionHint}>{t("empty.fields", { count: dataType.fields.length })}</span>
                      </Checkbox.Label>
                    </Checkbox>
                  </li>
                ))}
              </ul>
              {remaining > 0 && (
                <button type="button" className={`secondary-button medium-button ${styles.moreButton}`} onClick={onPickType}>
                  {t("empty.more", { count: remaining })}
                </button>
              )}
              <button type="button" className={`cta-button medium-button ${styles.createButton}`} disabled={selected.length === 0 || busy} onClick={createTables}>
                {busy ? tCommon("action.creating") : t("empty.create", { count: selected.length })}
              </button>
            </>
          )}
        </section>

        <section className={styles.card} aria-labelledby="start-blank">
          <div className={styles.cardHead}>
            <h3 id="start-blank" className={styles.cardTitle}>
              {t("empty.blank")}
            </h3>
          </div>
          <p className={styles.cardText}>
            {t.rich("empty.blankText", { code: (chunks) => <code>{chunks}</code> })}
          </p>
          <button type="button" className={`secondary-button medium-button ${styles.blankButton}`} onClick={onBlank}>
            <Plus size={14} strokeWidth={2.2} />
            {t("empty.newTable")}
          </button>
        </section>
      </div>

      {database.access.length === 0 && (
        <div className={styles.nobody}>
          <div>
            <p className={styles.nobodyTitle}>{t("nobody.title")}</p>
            <p className={styles.cardText}>{t("nobody.database")}</p>
          </div>
          <Link className="secondary-button medium-button" href={ROUTES.projectWorkflows(projectRef)}>
            {t("nobody.open")}
          </Link>
        </div>
      )}
    </div>
  );
}
