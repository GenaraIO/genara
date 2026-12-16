"use client";

import { useT } from "@/i18n";
import styles from "./PluginRunLog.module.scss";

export interface PluginRunLogProps {
  /** What each plugin said through ctx.log, by plugin id. */
  logs?: Record<string, string[]>;
  /** How the run ended when it did not finish, e.g. "crashed (exit 1)". */
  crashed?: string;
  stderr?: string;
  /** The runner keeps a result for an hour; after that only this note is left. */
  expired?: boolean;
}

// Plugin output is technical by nature: closed by default, opened only by someone who asks for it (Raphael, 2026-11-14).
export default function PluginRunLog({ logs = {}, crashed, stderr, expired = false }: PluginRunLogProps) {
  const t = useT("plugin");
  const said = Object.entries(logs).filter(([, lines]) => lines.length > 0);
  if (!expired && !crashed && !stderr && said.length === 0) return null;

  return (
    <details className={styles.details}>
      <summary className={styles.summary}>{t("runLog.title")}</summary>
      <div className={styles.body}>
        {expired && <p className={styles.note}>{t("runLog.expired")}</p>}
        {crashed && <p className={styles.label}>{t("runLog.ended", { reason: crashed })}</p>}
        {said.map(([pluginId, lines]) => (
          <div key={pluginId}>
            <p className={styles.label}>{pluginId}</p>
            <pre className={styles.code}>{lines.join("\n")}</pre>
          </div>
        ))}
        {stderr && (
          <div>
            <p className={styles.label}>stderr</p>
            <pre className={styles.code}>{stderr}</pre>
          </div>
        )}
      </div>
    </details>
  );
}
