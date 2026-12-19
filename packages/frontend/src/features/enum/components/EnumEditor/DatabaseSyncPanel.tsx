"use client";

import { AlertTriangle, CheckCircle2, Cylinder, Link2 } from "lucide-react";
import { useTableDesignHints } from "@/features/table";
import { useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import type { EnumResponse } from "@core/schemas/enum";
import { useEnumDatabase } from "../../hooks";
import { collectEnumSync, type EnumShape, type EnumSyncIssue } from "../../database";
import styles from "./DatabaseSyncPanel.module.scss";

type Props = {
  projectId: string;
  definition: EnumResponse;
  /** The values and kind being edited; the panel shows what saving them would change. */
  draft: EnumShape;
  dirty: boolean;
};

/** Where the enum sits in the modelled databases, whether every column still fits it, and columns that could use it. */
export default function DatabaseSyncPanel({ projectId, definition, draft, dirty }: Props) {
  const t = useT("enum");
  const { tables, link, settle, nameDatabase, busy } = useEnumDatabase(projectId);
  const states = collectEnumSync(definition.id, draft, tables);
  const { data: hints = [] } = useTableDesignHints(projectId);
  // The server suggests an enum for a column whose values match one; only this enum's suggestions count here.
  const linkable = hints.flatMap((hint) =>
    hint.fixes.flatMap((fix) => {
      if (fix.kind !== "set-enum" || fix.enumId !== definition.id) return [];
      const columnId = tables.find((table) => table.id === hint.tableId)?.columns.find((column) => column.name === fix.column)?.id;
      return columnId ? [{ tableId: hint.tableId, columnId, column: fix.column }] : [];
    }),
  );
  const formatColumnPath = (tableId: string, column: string) =>
    `${tables.find((table) => table.id === tableId)?.name ?? ""}.${column}`;

  const describe = (issue: EnumSyncIssue) => {
    const column = `${issue.table}.${issue.column}`;
    if (issue.kind === "type")
      return t("sync.typeIssue", { column, type: issue.type, expected: issue.expected });
    return t("sync.valuesIssue", { column, values: issue.missing.join(", ") });
  };

  const run = async (action: () => Promise<unknown>, done: string) => {
    try {
      await action();
      toast.success(done);
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_TABLE_SAVE_FAILED"));
    }
  };

  return (
    <section className={styles.panel} aria-label={t("sync.title")}>
      {states.length === 0 && <p className={styles.none}>{t("sync.none")}</p>}
      {states.map((state) => (
        <div key={state.databaseId} className={styles.database}>
          <div className={styles.head}>
            <Cylinder size={14} aria-hidden className={styles.icon} />
            <span className={styles.name}>{nameDatabase(state.databaseId)}</span>
            <span className={styles.count}>{t("sync.columns", { count: state.columns })}</span>
          </div>
          {state.issues.length === 0 ? (
            <p className={styles.ok}>
              <CheckCircle2 size={14} aria-hidden />
              {t("sync.inSync")}
            </p>
          ) : (
            <>
              <ul className={styles.issues}>
                {state.issues.map((issue) => (
                  <li
                    key={`${issue.kind}.${issue.tableId}.${issue.column}`}
                    className={styles.issue}>
                    <AlertTriangle size={14} aria-hidden />
                    <span>{describe(issue)}</span>
                  </li>
                ))}
              </ul>
              {dirty ? (
                <p className={styles.note}>{t("sync.onSave")}</p>
              ) : (
                <button
                  type="button"
                  className="secondary-button small-button"
                  disabled={busy}
                  onClick={() =>
                    run(
                      () => settle(definition.id, definition),
                      t("sync.fixed", { column: nameDatabase(state.databaseId) }),
                    )
                  }>
                  {t("sync.fix")}
                </button>
              )}
            </>
          )}
        </div>
      ))}
      {linkable.map((hint) => {
        const column = formatColumnPath(hint.tableId, hint.column);
        return (
          <div key={`${hint.tableId}.${hint.columnId}`} className={styles.linkable}>
            <span className={styles.linkText}>{t("sync.linkable", { column })}</span>
            <button
              type="button"
              className="secondary-button small-button"
              disabled={busy}
              onClick={() =>
                run(
                  () => link(hint.tableId, hint.columnId, definition.id),
                  t("sync.linked", { column }),
                )
              }>
              <Link2 size={13} aria-hidden />
              {t("sync.link")}
            </button>
          </div>
        );
      })}
    </section>
  );
}
