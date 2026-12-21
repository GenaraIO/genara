"use client";

import Link from "next/link";
import { Check, TriangleAlert } from "lucide-react";
import PluginIcon from "../PluginIcon/PluginIcon";
import VerifiedBadge from "../VerifiedBadge/VerifiedBadge";
import { categoryLabel, isInstalled } from "../../presentation";
import type { Plugin } from "../../types";
import { useT } from "@/i18n";
import styles from "./PluginTile.module.scss";

interface PluginTileProps {
  plugin: Plugin;
  href: string;
  unmetDependencies: string[];
  isBusy: boolean;
  onInstall: () => void;
}

export default function PluginTile({
  plugin,
  href,
  unmetDependencies,
  isBusy,
  onInstall,
}: PluginTileProps) {
  const t = useT("plugin");
  const { manifest } = plugin;
  const name = manifest.displayName ?? manifest.id;

  return (
    <article className={styles.tile}>
      <div className={styles.top}>
        <span className={styles.icon}>
          <PluginIcon pluginId={manifest.id} size={15} icons={manifest} />
        </span>
        <span className={styles.category}>{categoryLabel(manifest.category)}</span>
      </div>
      <div className={styles.body}>
        <h3 className={styles.name}>
          <Link href={href} className={styles.link}>
            {name}
          </Link>
        </h3>
        <p className={styles.description}>{manifest.description}</p>
      </div>
      {manifest.deprecationNote && (
        <p className={styles.warning} role="status" title={manifest.deprecationNote}>
          <TriangleAlert size={12} />
          {t("tile.deprecated")}
        </p>
      )}
      {isInstalled(plugin) && unmetDependencies.length > 0 && (
        <p className={styles.warning} role="status">
          <TriangleAlert size={12} />
          {t("tile.needs", { deps: unmetDependencies.join(", ") })}
        </p>
      )}
      <div className={styles.footer}>
        <span className={styles.vendorRow}>
          <span className={styles.vendor} title={t("tile.by", { vendor: manifest.vendor })}>
            {t("tile.by", { vendor: manifest.vendor })}
          </span>
          <VerifiedBadge verified={manifest.verified} size={12} />
        </span>
        {isInstalled(plugin) ? (
          <span className={styles.installed}>
            <Check size={12} />
            {t("tile.installed")}
          </span>
        ) : (
          <button type="button" className={styles.install} disabled={isBusy} onClick={onInstall}>
            {isBusy ? t("detail.installing") : t("tile.install")}
          </button>
        )}
      </div>
    </article>
  );
}
