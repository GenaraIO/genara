"use client";

import { useCallback, useMemo, useState, type ReactNode } from "react";
import Link from "next/link";
import { FileArchive } from "lucide-react";
import { Checkbox, Radio, Select, Textbox } from "@/components/ui";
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
  /** Names the archive; the caller passes the project's current slug. */
  projectSlug: string;
  serviceCount: number;
  onStart?: () => void;
  onError?: (message: string) => void;
}

/** Shown as the archive's contents; what actually lands in it is the plugins' business. */
const ARCHIVE_EXTRAS = [
  { id: "compose", file: "docker-compose.yml", hint: "extra.compose", on: true },
  { id: "readme", label: "extra.readme", hint: "extra.readme.hint", on: true },
  { id: "env", file: ".env.example", hint: "extra.env", on: true },
  { id: "git", label: "extra.git", hint: "extra.git.hint", on: false },
] as const;

const STACK_CATEGORIES = ["framework", "persistence", "deployment"];

export default function NewExportPanel({
  projectId,
  projectRef,
  projectSlug,
  serviceCount,
  onStart,
  onError,
}: NewExportPanelProps) {
  const t = useT("export");
  const code = (chunks: ReactNode) => <code>{chunks}</code>;
  // The field holds the name only; the extension is not the user's to type.
  const [baseName, setBaseName] = useState(projectSlug);
  const fileName = `${baseName.trim() || projectSlug}.zip`;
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
            <FileArchive size={16} className={styles.optionIcon} aria-hidden="true" />
            <span className={styles.optionBody}>
              <span className={styles.optionTitle}>{t("destination.zip")}</span>
              <span className={styles.optionNote}>{t("panel.zipNote")}</span>
            </span>
            <Radio.Input name="export-destination" checked readOnly />
            <Radio.Indicator className={styles.optionMark} />
          </label>
        </div>

        <div className={styles.fields}>
          <div className={styles.fieldGrid}>
            <Textbox.Root label={t("panel.fileName")}>
              <Textbox.InputWrapper>
                <Textbox.Input
                  className={styles.fileName}
                  value={baseName}
                  onChange={(event) => setBaseName(event.target.value)}
                />
              </Textbox.InputWrapper>
              <Textbox.Helper>
                <span className={styles.fileName}>{fileName}</span>
              </Textbox.Helper>
            </Textbox.Root>

            <Select.Root label={t("panel.layout")}>
              <Select.Input
                ariaLabel={t("panel.layout")}
                value="per-service"
                options={[{ value: "per-service", label: t("panel.perService") }]}
                disabled
              />
            </Select.Root>
          </div>

          <div className={styles.extras}>
            {ARCHIVE_EXTRAS.map((extra) => (
              <Checkbox key={extra.id} className={styles.extra}>
                <Checkbox.Input checked={extra.on} disabled readOnly />
                <Checkbox.Indicator />
                <Checkbox.Label>
                  {"file" in extra ? extra.file : t(extra.label)}{" "}
                  <span className={styles.extraHint}>{t(extra.hint)}</span>
                </Checkbox.Label>
              </Checkbox>
            ))}
          </div>

          <p className={styles.note}>
            {t("panel.zipNoteLong")}
          </p>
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
            {t.rich("result.zip", { code }, { file: fileName })}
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
