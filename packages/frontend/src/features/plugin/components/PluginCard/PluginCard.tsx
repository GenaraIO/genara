"use client";

import { Check, Layers, Code2 } from "lucide-react";
import PluginIcon from "../PluginIcon/PluginIcon";
import VerifiedBadge from "../VerifiedBadge/VerifiedBadge";
import {
  activePaths,
  activeRuleCount,
  categoryLabel,
  manifestRules,
  scopeLabel,
} from "../../presentation";
import type { Plugin } from "../../types";
import { useT } from "@/i18n";
import styles from "./PluginCard.module.scss";

interface PluginCardProps {
  plugin: Plugin;
  isInstalled: boolean;
  totalServices: number;
  isBusy?: boolean;
  onInstall: () => void;
  onOpenSetup: () => void;
  onConfigure: () => void;
  onRemove: () => void;
}

export default function PluginCard({
  plugin,
  isInstalled,
  totalServices,
  isBusy = false,
  onInstall,
  onOpenSetup,
  onConfigure,
  onRemove,
}: PluginCardProps) {
  const t = useT("plugin");
  const { manifest, installation } = plugin;
  const ruleCount = activeRuleCount(installation.config.rules);
  const rules = manifestRules(manifest);
  const paths = activePaths(manifest, installation.config.options);

  return (
    <article className={styles.card}>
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

        {isInstalled && (
          <span className={styles.installedBadge}>
            <Check size={12} />
            {t("card.installed")}
          </span>
        )}
      </header>

      <p className={styles.description}>{manifest.description}</p>

      <div className={styles.meta}>
        <span className={styles.metaItem}>
          <Layers size={13} />
          {isInstalled ? scopeLabel(installation.serviceIds, totalServices) : t("card.notApplied")}
        </span>
        {rules.length > 0 && (
          <span className={styles.metaItem}>
            {t("card.rules", { active: ruleCount, total: rules.length })}
          </span>
        )}
        {paths.length > 0 && (
          <span className={styles.metaItem}>
            <Code2 size={13} />
            <code>{paths.join(", ")}</code>
          </span>
        )}
      </div>

      <div className={styles.actions}>
        {isInstalled ? (
          <>
            <button className="cta-button small-button" disabled={isBusy} onClick={onConfigure}>
              {t("card.configure")}
            </button>
            <button
              className={`small-button ${styles.dangerButton}`}
              disabled={isBusy}
              onClick={onRemove}>
              {t("card.remove")}
            </button>
          </>
        ) : (
          <>
            <button className="cta-button small-button" disabled={isBusy} onClick={onInstall}>
              {isBusy ? t("detail.installing") : t("card.install")}
            </button>
            <button
              className="secondary-button small-button"
              disabled={isBusy}
              onClick={onOpenSetup}>
              {t("card.setUp")}
            </button>
          </>
        )}
      </div>
    </article>
  );
}
