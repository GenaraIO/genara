"use client";

import Link from "next/link";
import { Cog, Plus } from "lucide-react";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import type { ServiceView } from "../../useServiceView";
import { EmptyTab } from "../shared";
import type { ServiceActions } from "../shared";
import { useT } from "@/i18n";
import styles from "./ProcessesTab.module.scss";
import shared from "../shared/shared.module.scss";

type Props = { view: ServiceView; projectRef: ProjectRef; actions: ServiceActions };

export default function ProcessesTab({ view, projectRef, actions }: Props) {
  const t = useT("serviceDetail");
  if (view.processes.length === 0) {
    return (
      <EmptyTab
        icon={<Cog size={20} strokeWidth={1.6} />}
        title={t("processesTab.emptyTitle")}
        text={t("processesTab.emptyText")}
        example={t("processesTab.example")}>
        <button type="button" className={shared.buttonPrimary} onClick={actions.newProcess}>
          <Plus size={12} strokeWidth={2.2} />
          {t("processesTab.new")}
        </button>
        <Link href={ROUTES.projectProcesses(projectRef)} className={shared.button}>
          {t("processesTab.all")}
        </Link>
      </EmptyTab>
    );
  }

  return (
    <div className={shared.tableCard} role="table" aria-label={t("processesTab.table")}>
      <div className={`${shared.tableHead} ${styles.processGrid}`} role="row">
        <span role="columnheader">{t("processesTab.process")}</span>
        <span role="columnheader">{t("processesTab.description")}</span>
      </div>
      {view.processes.map((process) => (
        <button
          key={process.id}
          type="button"
          role="row"
          className={`${shared.tableRow} ${styles.processGrid}`}
          title={process.name}
          onClick={() => actions.openProcess(process)}>
          <span className={shared.monoName}>{process.name}</span>
          <span className={process.description ? shared.cellMuted : shared.cellDim}>
            {process.description || "—"}
          </span>
        </button>
      ))}
    </div>
  );
}
