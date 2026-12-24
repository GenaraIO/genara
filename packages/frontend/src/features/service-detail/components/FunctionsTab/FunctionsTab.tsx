"use client";

import Link from "next/link";
import { Cog, Plus } from "lucide-react";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import type { ServiceView } from "../../useServiceView";
import { EmptyTab } from "../shared";
import type { ServiceActions } from "../shared";
import { useT } from "@/i18n";
import styles from "./FunctionsTab.module.scss";
import shared from "../shared/shared.module.scss";

type Props = { view: ServiceView; projectRef: ProjectRef; actions: ServiceActions };

export default function FunctionsTab({ view, projectRef, actions }: Props) {
  const t = useT("serviceDetail");
  if (view.functions.length === 0) {
    return (
      <EmptyTab
        icon={<Cog size={20} strokeWidth={1.6} />}
        title={t("functionsTab.emptyTitle")}
        text={t("functionsTab.emptyText")}
        example={t("functionsTab.example")}>
        <button type="button" className={shared.buttonPrimary} onClick={actions.newFunction}>
          <Plus size={12} strokeWidth={2.2} />
          {t("functionsTab.new")}
        </button>
        <Link href={ROUTES.projectFunctions(projectRef)} className={shared.button}>
          {t("functionsTab.all")}
        </Link>
      </EmptyTab>
    );
  }

  return (
    <div className={shared.tableCard} role="table" aria-label={t("functionsTab.table")}>
      <div className={`${shared.tableHead} ${styles.functionGrid}`} role="row">
        <span role="columnheader">{t("functionsTab.function")}</span>
        <span role="columnheader">{t("functionsTab.description")}</span>
      </div>
      {view.functions.map((fn) => (
        <button
          key={fn.id}
          type="button"
          role="row"
          className={`${shared.tableRow} ${styles.functionGrid}`}
          title={fn.name}
          onClick={() => actions.openFunction(fn)}>
          <span className={shared.monoName}>{fn.name}</span>
          <span className={fn.description ? shared.cellMuted : shared.cellDim}>{fn.description || "—"}</span>
        </button>
      ))}
    </div>
  );
}
