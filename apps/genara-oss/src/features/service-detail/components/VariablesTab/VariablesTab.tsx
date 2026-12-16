"use client";

import { useState } from "react";
import Link from "next/link";
import { VALUE_MASK } from "@/features/environment-variable";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { matchesVariableFilter, type VariableFilter } from "../../model";
import type { ServiceView } from "../../useServiceView";
import styles from "./VariablesTab.module.scss";
import shared from "../shared/shared.module.scss";

type Props = { view: ServiceView; projectRef: ProjectRef };

const FILTERS = [
  ["all", "vars.all"],
  ["overridden", "vars.overridden"],
  ["inherited", "vars.inherited"],
  ["missing", "vars.missing"],
] as const satisfies [VariableFilter, string][];

function Value({ value, masked, secret }: { value: string | null; masked: boolean; secret: boolean }) {
  const t = useT("serviceDetail");
  if (secret) return <span className={shared.cellDim}>{t("vars.valueSecret")}</span>;
  if (value === null) return <span className={styles.valueMissing}>{t("vars.valueMissing")}</span>;
  if (masked) return <span className={shared.cellMonoMuted}>{VALUE_MASK}</span>;
  if (value === "") return <span className={shared.cellDim}>{t("vars.valueEmpty")}</span>;
  return (
    <span className={shared.cellMonoMuted} title={value}>
      {value}
    </span>
  );
}

export default function VariablesTab({ view, projectRef }: Props) {
  const t = useT("serviceDetail");
  const [filter, setFilter] = useState<VariableFilter>("all");
  const rows = view.variables.filter((row) => matchesVariableFilter(row, filter));

  return (
    <div className={shared.tabStack}>
      <div className={shared.toolbar}>
        <div className={shared.chips} role="group" aria-label={t("vars.filter")}>
          {FILTERS.map(([id, label]) => (
            <button
              key={id}
              type="button"
              aria-pressed={filter === id}
              className={`${shared.chip} ${filter === id ? shared.chipActive : ""}`}
              onClick={() => setFilter(id)}>
              {t(label)}
              <span className={shared.chipCount}>
                {view.variables.filter((row) => matchesVariableFilter(row, id)).length}
              </span>
            </button>
          ))}
        </div>
        <span className={styles.toolbarHint}>
          {t("vars.hint")}
        </span>
      </div>

      <div className={shared.tableCard} role="table" aria-label={t("vars.table")}>
        <div className={`${shared.tableHead} ${styles.varGrid}`} role="row">
          <span role="columnheader">{t("vars.key")}</span>
          <span role="columnheader">{t("vars.scope")}</span>
          <span role="columnheader">{t("vars.valueHere")}</span>
          <span role="columnheader">{t("vars.projectDefault")}</span>
        </div>
        {rows.map((row) => (
          <Link
            key={row.variable.id}
            role="row"
            href={ROUTES.projectEnvironmentVariable(projectRef, row.variable.key)}
            className={`${shared.tableRow} ${styles.varGrid} ${shared.rowShort}`}
            title={row.variable.key}>
            <span className={shared.monoNameSmall}>{row.variable.key}</span>
            <span className={row.scope === "overridden" ? styles.scopeOverridden : styles.scopeInherited}>
              {t(`vars.scope.${row.scope}`)}
            </span>
            <Value value={row.value} masked={row.variable.masked} secret={row.variable.kind === "secret"} />
            {row.variable.value === null ? (
              <span className={shared.cellDim}>{t("vars.none")}</span>
            ) : (
              <Value value={row.variable.value} masked={row.variable.masked} secret={false} />
            )}
          </Link>
        ))}
        {view.variables.length === 0 && (
          <div className={shared.tableEmpty}>
            {t("vars.emptyList")}{" "}
            <Link href={ROUTES.projectEnvironmentVariables(projectRef)} className={shared.link}>
              {t("vars.open")}
            </Link>
          </div>
        )}
        {view.variables.length > 0 && rows.length === 0 && (
          <div className={shared.tableEmpty}>{t("vars.noMatch")}</div>
        )}
      </div>
    </div>
  );
}
