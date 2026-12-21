"use client";

import { useCallback, useMemo, type ReactNode } from "react";
import Link from "next/link";
import { FolderOpen } from "lucide-react";
import { Radio } from "@/components/ui";
import { usePlugins } from "@/features/plugin";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import styles from "./NewExportPanel.module.scss";
import { startProjectExport } from "../../api";
import { adoptableRun, useExportRuns } from "../../hooks";
import ExportRunButton from "../ExportRunButton/ExportRunButton";
import InstantExportButton from "../InstantExportButton/InstantExportButton";

export interface NewExportPanelProps {
  projectId: string;
  projectRef: ProjectRef;
  /** The project's current slug, for the command line equivalent. */
  projectSlug: string;
  /** The project folder the export renders into. */
  folder?: string;
  serviceCount: number;
  onStart?: () => void;
  onError?: (message: string) => void;
}

const STACK_CATEGORIES = ["framework", "persistence", "deployment"];

export default function NewExportPanel({
  projectId,
  projectRef,
  projectSlug,
  folder,
  serviceCount,
  onStart,
  onError,
}: NewExportPanelProps) {
  const t = useT("export");
  const code = (chunks: ReactNode) => <code>{chunks}</code>;
  // What the button does, typed in a terminal: the same render, the same folder.
  const command = `genara render --project ${projectSlug}`;
  const target = folder ?? t("destination.folder");
  const runs = useExportRuns();
  const { data: plugins = [] } = usePlugins(projectId);

  const begin = useCallback(() => startProjectExport(projectId), [projectId]);

  const { stack, rest } = useMemo(() => {
    const enabled = plugins.filter((plugin) => plugin.installation.enabled);
    return {
      stack: enabled.filter((plugin) => STACK_CATEGORIES.includes(plugin.manifest.category ?? "")),
      rest: enabled.filter((plugin) => !STACK_CATEGORIES.includes(plugin.manifest.category ?? "")),
    };
  }, [plugins]);

  const nameOf = (plugin: (typeof plugins)[number]) =>
    plugin.manifest.displayName ?? plugin.manifest.id;

  return (
    <div className={styles.panel}>
      <section className={styles.step}>
        <h3 className={styles.stepTitle}>{t("panel.destination")}</h3>
        <div className={styles.options}>
          <label className={`${styles.option} ${styles.optionTrailing} ${styles.optionActive}`}>
            <FolderOpen size={16} className={styles.optionIcon} aria-hidden="true" />
            <span className={styles.optionBody}>
              <span className={styles.optionTitle}>{t("destination.folder")}</span>
              <span className={styles.optionNote}>{t("panel.folderNote")}</span>
            </span>
            <Radio.Input name="export-destination" checked readOnly />
            <Radio.Indicator className={styles.optionMark} />
          </label>
        </div>

        <div className={styles.fields}>
          <dl className={styles.facts}>
            <dt>{t("panel.folder")}</dt>
            <dd className={styles.path}>{target}</dd>
            <dt>{t("panel.command")}</dt>
            <dd className={styles.path}>{command}</dd>
          </dl>
          <p className={styles.note}>{t("panel.folderNoteLong")}</p>
        </div>
      </section>

      <section className={styles.step}>
        <h3 className={styles.stepTitle}>
          {t("panel.included")}
          <span className={styles.stepHint}>{t("panel.includedHint")}</span>
        </h3>

        <div className={styles.summary}>
          <div className={styles.summaryRow}>
            <span className={styles.summaryLabel}>{t("panel.stack")}</span>
            <span className={styles.chips}>
              {stack.length === 0 ? (
                <span className={styles.note}>{t("panel.noFramework")}</span>
              ) : (
                stack.map((plugin) => (
                  <span key={plugin.manifest.id} className={styles.chip}>
                    {nameOf(plugin)}
                  </span>
                ))
              )}
            </span>
            <Link className={styles.rowLink} href={ROUTES.projectSettings(projectRef)}>
              {t("panel.projectSettings")}
            </Link>
          </div>

          <div className={styles.divider} />

          <div className={styles.summaryRow}>
            <span className={styles.summaryLabel}>{t("panel.plugins")}</span>
            <span className={styles.chips}>
              {rest.length === 0 ? (
                <span className={styles.note}>{t("panel.nothingBeyond")}</span>
              ) : (
                rest.map((plugin) => (
                  <span key={plugin.manifest.id} className={styles.chip}>
                    {nameOf(plugin)}
                  </span>
                ))
              )}
            </span>
            <Link className={styles.rowLink} href={ROUTES.projectPlugins(projectRef)}>
              {t("panel.managePlugins")}
            </Link>
          </div>

          <p className={styles.note}>
            {t("panel.valuesNote")}
          </p>
        </div>
      </section>

      <footer className={styles.bar}>
        <div className={styles.result}>
          <span className={styles.resultLine}>
            {t("panel.whole")} →{" "}
            {t.rich("result.folder", { code }, { folder: target })}
          </span>
          <span className={styles.resultMeta}>
            {t("scope.services", { count: serviceCount })} ·{" "}
            {t("result.plugins", { count: stack.length + rest.length })}
          </span>
        </div>
        <div className={styles.actions}>
          <ExportRunButton
            begin={begin}
            adopted={adoptableRun(runs, projectId)}
            disabled={serviceCount === 0}
            onStart={onStart}
            onError={onError}
          />
          <InstantExportButton projectId={projectId} onStart={onStart} />
        </div>
      </footer>
    </div>
  );
}
