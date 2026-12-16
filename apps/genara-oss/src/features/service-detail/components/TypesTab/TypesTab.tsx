"use client";

import Link from "next/link";
import { Database, Plus } from "lucide-react";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { useT } from "@/i18n";
import { typeSource } from "../../model";
import type { ServiceView } from "../../useServiceView";
import { EmptyTab } from "../shared";
import type { ServiceActions } from "../shared";
import styles from "./TypesTab.module.scss";
import shared from "../shared/shared.module.scss";

type Props = { view: ServiceView; projectRef: ProjectRef; actions: ServiceActions };

export default function TypesTab({ view, projectRef, actions }: Props) {
  const t = useT("serviceDetail");
  if (view.types.length === 0) {
    return (
      <EmptyTab
        icon={<Database size={20} strokeWidth={1.6} />}
        title={t("typesTab.emptyTitle")}
        text={t("typesTab.emptyText")}
        example={t("typesTab.example")}>
        <button type="button" className={shared.buttonPrimary} onClick={actions.newType}>
          <Plus size={12} strokeWidth={2.2} />
          {t("typesTab.new")}
        </button>
        <Link href={ROUTES.projectDataTypes(projectRef)} className={shared.button}>
          {t("typesTab.browse")}
        </Link>
      </EmptyTab>
    );
  }

  return (
    <div className={shared.tabStack}>
      <span className={styles.intro}>
        {t("typesTab.intro")}
      </span>
      <div className={shared.tableCard} role="table" aria-label={t("typesTab.table")}>
        <div className={`${shared.tableHead} ${styles.typeGrid}`} role="row">
          <span role="columnheader">{t("typesTab.name")}</span>
          <span role="columnheader">{t("typesTab.fields")}</span>
          <span role="columnheader">{t("typesTab.count")}</span>
          <span role="columnheader">{t("typesTab.usedIn")}</span>
          <span role="columnheader" className={shared.alignRight}>
            {t("typesTab.source")}
          </span>
        </div>
        {view.types.map((row) => (
          <button
            key={row.dataType.id}
            type="button"
            role="row"
            className={`${shared.tableRow} ${styles.typeGrid}`}
            title={row.dataType.name}
            onClick={() => actions.openType(row.dataType.id)}>
            <span className={row.sharedWith === 0 ? shared.monoName : shared.monoNameMuted}>{row.dataType.name}</span>
            <span className={shared.cellMonoMuted}>{row.preview}</span>
            <span className={shared.cellSecondary}>{t("types.fields", { count: row.fieldCount })}</span>
            <span className={shared.cellSecondary}>{t("typesTab.endpoints", { count: row.usedIn })}</span>
            <span className={`${shared.cellMuted} ${shared.alignRight} ${shared.ellipsis}`}>{typeSource(row)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
