"use client";

import { useState } from "react";
import { AlertTriangle, X } from "lucide-react";
import { Checkbox, useModalDialog } from "@/components/ui";
import { activePaths } from "../../presentation";
import type { Plugin } from "../../types";
import { useT } from "@/i18n";
import styles from "./RemovePluginModal.module.scss";

interface RemovePluginModalProps {
  plugin: Plugin;
  /** Names of data types whose declaration style this plugin provides — they lose it. */
  affectedDataTypes?: string[];
  /** Enabled plugins that build on this one; each is turned off with it unless unticked. */
  dependents?: Plugin[];
  isRemoving?: boolean;
  onCancel: () => void;
  onConfirm: (choice: { alsoDisable: string[]; keep: string[] }) => void;
}

export default function RemovePluginModal({
  plugin,
  affectedDataTypes = [],
  dependents = [],
  isRemoving = false,
  onCancel,
  onConfirm,
}: RemovePluginModalProps) {
  const t = useT("plugin");
  const tCommon = useT("common");
  const { manifest, installation } = plugin;
  const paths = activePaths(manifest, installation.config.options);
  const [kept, setKept] = useState<Set<string>>(new Set());
  const toggle = (id: string, turnOff: boolean) =>
    setKept((current) => {
      const next = new Set(current);
      if (turnOff) next.delete(id);
      else next.add(id);
      return next;
    });
  const confirm = () => {
    const ids = dependents.map((dependent) => dependent.manifest.id);
    onConfirm({ alsoDisable: ids.filter((id) => !kept.has(id)), keep: ids.filter((id) => kept.has(id)) });
  };

  const dialog = useModalDialog(onCancel);

  return (
    <dialog
      className={styles.backdrop}
      role="alertdialog"
      aria-label={t("remove.label", { name: manifest.displayName ?? manifest.id })}
      {...dialog}>
      <div className={styles.modal} onClick={(event) => event.stopPropagation()}>
        <div className={styles.header}>
          <span className={styles.warningIcon}>
            <AlertTriangle size={18} />
          </span>
          <div>
            <p className={styles.eyebrow}>{t("remove.eyebrow")}</p>
            <h2 className={styles.title}>{t("remove.title", { name: manifest.displayName ?? manifest.id })}</h2>
          </div>
          <button className={styles.closeButton} onClick={onCancel} aria-label={tCommon("action.close")}>
            <X size={16} />
          </button>
        </div>

        <div className={styles.body}>
          {/* v2 lets a plugin declare no owned paths — then there is no deletion to warn about. */}
          {paths.length === 0 ? (
            <p>
              {t.rich("remove.noFiles", {
                name: () => <span className={styles.pluginName}>{manifest.displayName}</span>,
              })}
            </p>
          ) : (
            <>
              <p>
                {t.rich("remove.files", {
                  name: () => <span className={styles.pluginName}>{manifest.displayName}</span>,
                })}
              </p>

              <ul className={styles.pathList}>
                {paths.map((path) => (
                  <li key={path}>
                    <code>{path}</code>
                  </li>
                ))}
              </ul>
            </>
          )}

          {affectedDataTypes.length > 0 && (
            <div className={styles.affected}>
              <p className={styles.affectedTitle}>
                {t("remove.affected", { count: affectedDataTypes.length })}
              </p>
              <ul className={styles.affectedList}>
                {affectedDataTypes.map((name) => (
                  <li key={name}>{name}</li>
                ))}
              </ul>
            </div>
          )}

          {dependents.length > 0 && (
            <div className={styles.dependents}>
              <p className={styles.affectedTitle}>
                {t("remove.dependents", { name: manifest.displayName ?? manifest.id })}
              </p>
              <ul className={styles.dependentList}>
                {dependents.map((dependent) => {
                  const id = dependent.manifest.id;
                  return (
                    <li key={id}>
                      <Checkbox>
                        <Checkbox.Input
                          checked={!kept.has(id)}
                          disabled={isRemoving}
                          onChange={(event) => toggle(id, event.target.checked)}
                        />
                        <Checkbox.Indicator />
                        <Checkbox.Label>{dependent.manifest.displayName ?? id}</Checkbox.Label>
                      </Checkbox>
                      {kept.has(id) && <span className={styles.keptWarning}>{t("remove.kept")}</span>}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}

          <p className={styles.note}>
            {t.rich("remove.settingsKept", {
              name: () => <span className={styles.pluginName}>{manifest.displayName}</span>,
            })}
          </p>
        </div>

        <div className={styles.footer}>
          <button className="secondary-button medium-button" onClick={onCancel} disabled={isRemoving}>
            {tCommon("action.cancel")}
          </button>
          <button className={styles.confirmButton} onClick={confirm} disabled={isRemoving}>
            {isRemoving ? t("remove.removing") : t("remove.submit")}
          </button>
        </div>
      </div>
    </dialog>
  );
}
