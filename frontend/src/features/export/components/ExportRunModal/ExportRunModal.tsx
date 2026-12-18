"use client";

import { useState } from "react";
import { AlertTriangle, Check, Copy, Download, Plug, ScrollText, X, type LucideIcon } from "lucide-react";
import { Modal, Tabs } from "@/components/ui";
import { useT } from "@/i18n";
import { formatAbsoluteDateTime, formatRelativeTime } from "@/utils/dateTime/time-formater";
import styles from "./ExportRunModal.module.scss";
import { downloadExportArchive, type ExportHistoryEntry, type ExportStep } from "../../api";
import {
  archiveIsGone,
  describeActor,
  describeArchive,
  formatByteSize,
  formatDuration,
  formatStepDuration,
  FULL_LOG,
  fullTerminal,
  initialStep,
  isDownloadable,
  plainTerminal,
  shortPluginName,
  stepLabel,
  stepTerminal,
  type TerminalLine,
} from "../../history";

export interface ExportRunModalProps {
  run: ExportHistoryEntry;
  projectLabel: string;
  onClose: () => void;
  onError?: (message: string) => void;
}

const PLUGINS_SHOWN = 6;

// Controlled: the whole row opens it, and a table row cannot wrap a trigger.
export default function ExportRunModal({ onClose, ...props }: ExportRunModalProps) {
  return (
    <Modal open onOpenChange={(next) => !next && onClose()}>
      <Modal.Content className={styles.content}>
        <RunDetail {...props} onClose={onClose} />
      </Modal.Content>
    </Modal>
  );
}

function RunDetail({ run, projectLabel, onError }: ExportRunModalProps) {
  const t = useT("export");
  const [pending, setPending] = useState(false);
  const [allPlugins, setAllPlugins] = useState(false);
  // Here, not through onError: this dialog covers the caller's banner.
  const [failure, setFailure] = useState<string | null>(null);
  const [gone, setGone] = useState(false);

  const download = async () => {
    setPending(true);
    setFailure(null);
    const { error, code } = await downloadExportArchive(
      run.id,
      run.filename ?? `${projectLabel}.zip`,
    );
    setPending(false);
    if (!error) return;

    setFailure(error);
    if (archiveIsGone(code)) setGone(true);
    else onError?.(error);
  };

  const steps = run.steps ?? [];
  const log = run.log ?? [];
  const [selected, setSelected] = useState(() => initialStep(steps));
  const idle = log.filter((line) => line.kind === "idle").length;
  const plugins = Object.entries(run.pluginVersions ?? {});
  const shown = allPlugins ? plugins : plugins.slice(0, PLUGINS_SHOWN);
  const duration = formatDuration(run);

  return (
    <>
      <Modal.Header className={styles.header}>
        <div className={styles.headText}>
          <h2 className={styles.title}>{t("modal.run")}</h2>
          <span className={`${styles.pill} ${styles[run.status]}`}>{t(`status.${run.status}`)}</span>
          {idle > 0 && (
            <span className={`${styles.pill} ${styles.warning}`}>
              {t("log.warnings", { count: idle })}
            </span>
          )}
          <p className={styles.subtitle}>
            {t.rich(
              "modal.subtitle",
              {
                time: (chunks) => (
                  <time dateTime={run.startedAt} title={formatAbsoluteDateTime(run.startedAt)}>
                    {chunks}
                  </time>
                ),
              },
              {
                what: projectLabel,
                where: describeArchive(run),
                when: formatRelativeTime(run.startedAt),
                who: describeActor(run),
              },
            )}
          </p>
        </div>
        <div className={styles.headActions}>
          {isDownloadable(run) && !gone && (
            <button
              type="button"
              className="cta-button medium-button"
              onClick={() => void download()}
              disabled={pending}>
              <Download size={16} aria-hidden="true" />
              {t("modal.download")}
            </button>
          )}
          <Modal.Close />
        </div>
      </Modal.Header>

      <Modal.Body className={styles.body}>
        {failure && (
          <p className={styles.failure} role="alert">
            {failure}
          </p>
        )}
        <div className={styles.columns}>
          <Tabs.Root
            value={selected}
            onValueChange={setSelected}
            orientation="vertical"
            className={styles.runLog}>
            <section className={styles.steps}>
              <h3 className={styles.columnTitle}>
                {t("modal.steps")}
                {duration && <span className={styles.columnHint}>· {duration}</span>}
              </h3>
              <Tabs.List label={t("modal.stepsLabel")} className={styles.stepList}>
                {steps.map((step, index) => (
                  <StepTab key={`${step.phase}-${index}`} step={step} value={String(index)} />
                ))}
                <Tabs.Tab value={FULL_LOG} className={`${styles.stepTab} ${styles.fullLogTab}`}>
                  <span className={styles.stepIcon}>
                    <ScrollText size={12} aria-hidden="true" />
                  </span>
                  <span className={styles.stepName}>{t("modal.fullLog")}</span>
                </Tabs.Tab>
              </Tabs.List>
              {steps.length === 0 && <p className={styles.note}>{t("modal.noSteps")}</p>}
            </section>

            {steps.map((step, index) => (
              <Tabs.Panel key={`${step.phase}-${index}`} value={String(index)} className={styles.log}>
                <Terminal title={stepLabel(step.phase)} lines={stepTerminal(step, run)} />
              </Tabs.Panel>
            ))}
            <Tabs.Panel value={FULL_LOG} className={styles.log}>
              {steps.length === 0 && log.length === 0 ? (
                <>
                  <h3 className={styles.columnTitle}>{t("modal.log")}</h3>
                  <p className={styles.note}>{t("modal.noLog")}</p>
                </>
              ) : (
                <Terminal title={t("modal.fullLog")} lines={fullTerminal(run)} />
              )}
            </Tabs.Panel>
          </Tabs.Root>

          <aside className={styles.rail}>
            <section className={styles.block}>
              <h3 className={styles.blockTitle}>{t("modal.output")}</h3>
              <dl className={styles.facts}>
                {run.fileCount !== undefined && <Fact label={t("modal.files")} value={String(run.fileCount)} />}
                <Fact label={t("modal.size")} value={formatByteSize(run.byteSize) ?? "—"} />
                <Fact
                  label={t("modal.archive")}
                  value={t(
                    run.status !== "succeeded"
                      ? "modal.archive.none"
                      : run.archiveExpired
                        ? "modal.archive.expired"
                        : "modal.archive.ready",
                  )}
                />
                {run.checksum && (
                  <Fact
                    label={t("modal.checksum")}
                    value={`${run.checksum.slice(0, 8)}…${run.checksum.slice(-4)}`}
                  />
                )}
              </dl>
            </section>

            <section className={styles.block}>
              <h3 className={styles.blockTitle}>{t("modal.builtWith")}</h3>
              {plugins.length === 0 ? (
                <p className={styles.note}>{t("modal.noPlugins")}</p>
              ) : (
                <>
                  <ul className={styles.plugins}>
                    {shown.map(([id, version]) => (
                      <li key={id} className={styles.plugin}>
                        <Plug size={12} aria-hidden="true" />
                        <span className={styles.pluginName}>{shortPluginName(id)}</span>
                        <span className={styles.pluginVersion}>{version}</span>
                      </li>
                    ))}
                  </ul>
                  {plugins.length > PLUGINS_SHOWN && (
                    <button
                      type="button"
                      className={styles.showAll}
                      onClick={() => setAllPlugins(!allPlugins)}>
                      {allPlugins ? t("modal.showFewer") : t("modal.showAll", { count: plugins.length })}
                    </button>
                  )}
                </>
              )}
            </section>
          </aside>
        </div>
      </Modal.Body>
    </>
  );
}

function StepTab({ step, value }: { step: ExportStep; value: string }) {
  const t = useT("export");
  const failed = step.status === "failed";
  return (
    <Tabs.Tab
      value={value}
      title={failed ? t("modal.stepFailed") : undefined}
      className={`${styles.stepTab} ${failed ? styles.stepTabFailed : ""}`}>
      <span className={`${styles.stepIcon} ${failed ? styles.stepFailed : styles.stepDone}`}>
        {failed ? <X size={12} aria-hidden="true" /> : <Check size={12} aria-hidden="true" />}
      </span>
      <span className={styles.stepName}>{stepLabel(step.phase)}</span>
      <span className={styles.stepTime}>{formatStepDuration(step.ms)}</span>
    </Tabs.Tab>
  );
}

const TONE_CLASS: Record<TerminalLine["tone"], string | undefined> = {
  heading: styles.logHeading,
  info: undefined,
  detail: styles.logDetail,
  warn: styles.logWarn,
  error: styles.logFailed,
  done: styles.logDone,
  failed: styles.logFailed,
};

const TONE_ICON: Partial<Record<TerminalLine["tone"], LucideIcon>> = {
  warn: AlertTriangle,
  done: Check,
  failed: X,
};

function Terminal({ title, lines }: { title: string; lines: TerminalLine[] }) {
  const t = useT("export");
  return (
    <>
      <h3 className={styles.columnTitle}>
        {t("modal.log")}
        <span className={styles.columnHint}>· {title}</span>
      </h3>
      <div className={styles.terminal}>
        <ol className={styles.logList}>
          {lines.map((line, index) => (
            <TerminalRow key={index} line={line} />
          ))}
        </ol>
        <footer className={styles.terminalFoot}>
          <span>{t("modal.lines", { count: lines.length })}</span>
          <button
            type="button"
            className={styles.copy}
            onClick={() => void navigator.clipboard?.writeText(plainTerminal(lines))}>
            <Copy size={12} aria-hidden="true" />
            {t("modal.copy")}
          </button>
        </footer>
      </div>
    </>
  );
}

function TerminalRow({ line }: { line: TerminalLine }) {
  const Icon = TONE_ICON[line.tone];
  return (
    <li className={`${styles.logLine} ${TONE_CLASS[line.tone] ?? ""}`}>
      <span className={styles.logSource}>{line.source}</span>
      <span className={styles.logText}>
        {Icon && <Icon size={12} aria-hidden="true" />}
        {line.text}
      </span>
    </li>
  );
}

const Fact = ({ label, value }: { label: string; value: string }) => (
  <>
    <dt className={styles.factLabel}>{label}</dt>
    <dd className={styles.factValue}>{value}</dd>
  </>
);
