"use client";

import { useEffect, useMemo } from "react";
import { Code2, ExternalLink, Trash2, X } from "lucide-react";
import { useModalDialog } from "@/components/ui";
import PluginIcon from "../PluginIcon/PluginIcon";
import VerifiedBadge from "../VerifiedBadge/VerifiedBadge";
import PluginElementLists from "./PluginElementLists";
import PluginRulesSection from "./PluginRulesSection";
import PluginSettingsSection from "./PluginSettingsSection";
import PluginServiceOverridesSection from "./PluginServiceOverridesSection";
import PluginPreviewSection from "./PluginPreviewSection";
import { usePluginDraft } from "./usePluginDraft";
import {
  activePaths,
  categoryLabel,
  isHttpUrl,
  manifestOptions,
  sameOptionValue,
} from "../../presentation";
import { appliesToType, listDefaults, type ListedElements } from "../../elements";
import type { Plugin, UpdatePluginRequest } from "../../types";
import { useT } from "@/i18n";
import styles from "./PluginDrawer.module.scss";

interface PluginDrawerProps {
  plugin: Plugin;
  // Every plugin of the project: they tell what this one gets and which elements are taken.
  catalog: Plugin[];
  elements: ListedElements;
  isInstalled: boolean;
  isSaving?: boolean;
  onClose: () => void;
  onSubmit: (patch: UpdatePluginRequest) => void;
  onRemove: () => void;
}

export default function PluginDrawer({
  plugin,
  catalog,
  elements,
  isInstalled,
  isSaving = false,
  onClose,
  onSubmit,
  onRemove,
}: PluginDrawerProps) {
  const t = useT("plugin");
  const tCommon = useT("common");
  const { manifest, installation } = plugin;
  const base = useMemo(() => (isInstalled ? installation.appliesTo : listDefaults(plugin, elements, catalog)), [isInstalled, installation, plugin, elements, catalog]);
  const draftState = usePluginDraft(plugin, base);
  const { draft, isDirty } = draftState;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const paths = activePaths(manifest, draft.options);
  const works = (manifest.appliesTo ?? []).length === 0 || draftState.elements.length > 0;
  const chosenServices = new Set(draftState.elements.filter(({ type }) => type === "service").map(({ id }) => id));
  const canSubmit = !isSaving && (isInstalled ? isDirty : true);

  const submit = () =>
    onSubmit(isInstalled ? draftState.patch() : { ...draftState.patch(), enabled: true });

  const dialog = useModalDialog(onClose);

  return (
    <dialog className={styles.backdrop} aria-label={t("drawer.label", { name: manifest.displayName ?? manifest.id })} {...dialog}>
      <aside className={styles.drawer} onClick={(event) => event.stopPropagation()}>
        <header className={styles.header}>
          <PluginIcon pluginId={manifest.id} size={22} icons={manifest} />
          <div className={styles.headerText}>
            <h2 className={styles.name}>{manifest.displayName}</h2>
            <p className={styles.vendor}>
              {manifest.vendor} <VerifiedBadge verified={manifest.verified} size={12} /> ·{" "}
              {categoryLabel(manifest.category)}
              {isInstalled && ` · v${installation.version}`}
            </p>
          </div>
          <button className={styles.closeButton} onClick={onClose} aria-label={tCommon("action.close")}>
            <X size={18} />
          </button>
        </header>

        <div className={styles.filesBar}>
          <Code2 size={14} />
          {/* v2 lets a plugin declare no owned paths — say so instead of inventing one. */}
          {paths.length === 0 ? (
            <span>{t("drawer.noFiles")}</span>
          ) : (
            <span>
              {t.rich("drawer.writes", {
                paths: () =>
                  paths.map((path, index) => (
                    <span key={path}>
                      {index > 0 && ", "}
                      <code>{path}</code>
                    </span>
                  )),
              })}
            </span>
          )}
        </div>

        <div className={styles.body}>
          <PluginSettingsSection
            manifest={manifest}
            options={draft.options}
            saved={isInstalled ? installation.config.options : undefined}
            canReset={manifestOptions(manifest).some(
              (option) =>
                !sameOptionValue(draft.options[option.key], installation.config.options[option.key]),
            )}
            disabled={isSaving}
            onChange={draftState.setOption}
            onReset={draftState.resetOptions}
          />

          <PluginElementLists
            plugin={plugin}
            catalog={catalog}
            elements={elements}
            selected={draftState.elements}
            stored={base}
            disabled={isSaving}
            onChange={draftState.setElementIds}
          />
          {!works && <p className={styles.sectionSubtitle}>{t("elements.nowhere")}</p>}

          {appliesToType(manifest, "service") && (
            <PluginServiceOverridesSection
              manifest={manifest}
              services={elements.service.filter((service) => chosenServices.has(service.id))}
              options={draft.options}
              serviceOptions={draft.serviceOptions}
              disabled={isSaving}
              onChange={draftState.setServiceOption}
              onReset={draftState.resetService}
            />
          )}

          <PluginPreviewSection pluginId={manifest.id} active />

          <PluginRulesSection
            manifest={manifest}
            rules={draft.rules}
            storedRules={installation.config.rules}
            disabled={isSaving}
            onChange={draftState.setRule}
            onEnableAll={draftState.enableAllRules}
            onDisableAll={draftState.disableAllRules}
            onReset={draftState.resetRules}
          />

          {manifest.docsUrl && isHttpUrl(manifest.docsUrl) && (
            <a
              className={styles.docsLink}
              href={manifest.docsUrl}
              target="_blank"
              rel="noreferrer noopener">
              {t("drawer.docs", { name: manifest.displayName ?? manifest.id })}
              <ExternalLink size={13} />
            </a>
          )}
        </div>

        <footer className={styles.footer}>
          {isInstalled ? (
            <button
              type="button"
              className={styles.removeButton}
              disabled={isSaving}
              onClick={onRemove}>
              <Trash2 size={14} />
              {t("drawer.remove")}
            </button>
          ) : (
            <span />
          )}

          <div className={styles.footerActions}>
            <button type="button" className="secondary-button medium-button" onClick={onClose}>
              {tCommon("action.cancel")}
            </button>
            <button type="button" className="cta-button medium-button" disabled={!canSubmit} onClick={submit}>
              {isSaving
                ? isInstalled
                  ? tCommon("action.saving")
                  : t("detail.installing")
                : isInstalled
                  ? tCommon("action.saveChanges")
                  : t("drawer.install")}
            </button>
          </div>
        </footer>
      </aside>
    </dialog>
  );
}
