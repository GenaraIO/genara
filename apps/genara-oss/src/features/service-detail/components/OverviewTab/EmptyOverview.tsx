"use client";

import Link from "next/link";
import { translate, useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import type { ServiceView } from "../../useServiceView";
import type { ServiceActions } from "../shared";
import RecentChangesCard from "./RecentChangesCard";
import styles from "./OverviewTab.module.scss";
import shared from "../shared/shared.module.scss";

type Props = { view: ServiceView; projectRef: ProjectRef; actions: ServiceActions };

function inheritedSummary(view: ServiceView): string {
  const plugins = view.plugins.filter((plugin) => plugin.on);
  const pluginNames = plugins.length ? ` (${plugins.map((plugin) => plugin.name).join(", ")})` : "";
  const variables = translate("serviceDetail", "empty.variables", { count: view.variables.length });
  return `${variables} · ${translate("serviceDetail", "empty.plugins", { count: plugins.length })}${pluginNames}`;
}

function connectionsNote(view: ServiceView): string {
  const count = view.uses.length + view.usedBy.length + view.databases.length;
  if (count > 0) return translate("serviceDetail", "empty.connections", { count });
  return translate("serviceDetail", "empty.notConnected");
}

function StartCard({ projectRef, actions }: Pick<Props, "projectRef" | "actions">) {
  const t = useT("serviceDetail");
  return (
    <div className={styles.startCard}>
      <div className={styles.startCopy}>
        <span className={styles.startTitle}>{t("empty.startTitle")}</span>
        <span className={styles.startText}>{t("empty.startText")}</span>
      </div>
      <div className={styles.startOptions}>
        <button
          type="button"
          className={`${styles.startOption} ${styles.startOptionPrimary}`}
          onClick={actions.newEndpoint}>
          <span className={styles.startOptionTitle}>{t("empty.addEndpoint")}</span>
          <span className={styles.startOptionText}>{t("empty.addEndpointText")}</span>
        </button>
        <button type="button" className={styles.startOption} onClick={actions.newType}>
          <span className={styles.startOptionTitle}>{t("empty.defineType")}</span>
          <span className={styles.startOptionText}>{t("empty.defineTypeText")}</span>
        </button>
        <Link href={ROUTES.projectWorkflows(projectRef)} className={styles.startOption}>
          <span className={styles.startOptionTitle}>{t("empty.drawWorkflow")}</span>
          <span className={styles.startOptionText}>{t("empty.drawWorkflowText")}</span>
        </Link>
      </div>
    </div>
  );
}

function NoteCard({ title, text, action }: { title: string; text: string; action?: { label: string; onClick: () => void } }) {
  return (
    <div className={styles.noteCard}>
      <span className={shared.cardTitle}>{title}</span>
      <span className={styles.noteText}>{text}</span>
      {action && (
        <button type="button" className={shared.linkButton} onClick={action.onClick}>
          {action.label}
        </button>
      )}
    </div>
  );
}

export default function EmptyOverview({ view, projectRef, actions }: Props) {
  const t = useT("serviceDetail");
  return (
    <div className={styles.overview}>
      <div className={styles.overviewColumn}>
        <StartCard projectRef={projectRef} actions={actions} />
        <div className={styles.overviewPair}>
          <NoteCard
            title={t("empty.dataTypes")}
            text={t("empty.dataTypesText")}
            action={{ label: t("empty.newType"), onClick: actions.newType }}
          />
          <NoteCard
            title={t("empty.events")}
            text={t("empty.eventsText")}
            action={{ label: t("empty.newEvent"), onClick: actions.newEvent }}
          />
        </div>
      </div>
      <div className={styles.overviewColumn}>
        <NoteCard title={t("empty.connectionsTitle")} text={connectionsNote(view)} />
        <NoteCard
          title={t("empty.inherited")}
          text={inheritedSummary(view)}
          action={{ label: t("empty.reviewVariables"), onClick: () => actions.goTab("vars") }}
        />
        <RecentChangesCard view={view} projectRef={projectRef} limit={3} />
      </div>
    </div>
  );
}
