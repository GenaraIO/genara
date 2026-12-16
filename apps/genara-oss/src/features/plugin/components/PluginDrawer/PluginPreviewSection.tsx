"use client";

import { useState } from "react";
import { FileCode2, Loader2 } from "lucide-react";
import { errorText, useT } from "@/i18n";
import { usePluginPreview } from "../../hooks";
import PluginRunLog from "../PluginRunLog/PluginRunLog";
import styles from "./PluginDrawer.module.scss";

interface Props {
  pluginId: string;
  // A preview runs the plugin's program, so it is fetched only while the drawer is open.
  active: boolean;
}

export default function PluginPreviewSection({ pluginId, active }: Props) {
  const t = useT("plugin");
  const { data, isPending, isError } = usePluginPreview(pluginId, active);
  const [selected, setSelected] = useState<string | null>(null);

  const files = data?.files ?? [];
  const current = files.find((file) => file.path === selected) ?? files[0];

  if (!active) return null;

  return (
    <section className={styles.section}>
      <h3 className={styles.sectionTitle}>{t("preview.title")}</h3>
      <p className={styles.sectionSubtitle}>{t("preview.subtitle")}</p>

      {isPending && (
        <p className={styles.previewState}>
          <Loader2 size={14} className={styles.spin} /> {t("preview.running")}
        </p>
      )}

      {isError && (
        <p className={styles.previewError}>{errorText("ERR_CLIENT_PLUGIN_PREVIEW_FAILED")}</p>
      )}

      {data?.crashed && (
        <p className={styles.previewError}>{errorText("ERR_CLIENT_PLUGIN_PREVIEW_FAILED")}</p>
      )}

      {data && data.failed.length > 0 && (
        <ul className={styles.previewError}>
          {data.failed.map((id) => (
            <li key={id}>{errorText("ERR_CLIENT_PLUGIN_PREVIEW_PLUGIN_FAILED", { field: id })}</li>
          ))}
        </ul>
      )}

      {data && (
        <>
          <p className={styles.previewStack}>
            {data.stack.map((entry) => (
              <span key={entry.id} className={entry.asked ? styles.stackAsked : styles.stackDep}>
                {entry.id}@{entry.version}
              </span>
            ))}
          </p>

          {data.crashed ? null : files.length === 0 ? (
            <p className={styles.previewState}>
              {t("preview.noFiles")}
            </p>
          ) : (
            <div className={styles.previewSplit}>
              <ul className={styles.previewTree}>
                {files.map((file) => (
                  <li key={file.path}>
                    <button
                      type="button"
                      className={file.path === current?.path ? styles.treeItemActive : styles.treeItem}
                      onClick={() => setSelected(file.path)}
                    >
                      <FileCode2 size={13} />
                      {file.path}
                    </button>
                  </li>
                ))}
              </ul>
              <pre className={styles.previewCode}>{current?.content ?? ""}</pre>
            </div>
          )}

          <PluginRunLog logs={data.logs} crashed={data.crashed} stderr={data.stderr} />
        </>
      )}
    </section>
  );
}
