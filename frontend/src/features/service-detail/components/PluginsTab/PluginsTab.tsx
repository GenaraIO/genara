"use client";

import Link from "next/link";
import { Switch } from "@/components/ui";
import { canDeselect, scopeUpdates, usePluginMutations } from "@/features/plugin";
import { translate, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { apiErrorMessage } from "@/utils/apiError";
import { ROUTES, type ProjectRef } from "@/utils/routes";

import type { ServicePluginRow, ServiceView } from "../../useServiceView";
import styles from "./PluginsTab.module.scss";
import shared from "../shared/shared.module.scss";

type Props = { view: ServiceView; projectId: string; projectRef: ProjectRef };

const meta = (row: ServicePluginRow) => `${row.plugin.manifest.vendor} · ${row.plugin.installation.version}`;

export default function PluginsTab({ view, projectId, projectRef }: Props) {
  const t = useT("serviceDetail");
  const { update } = usePluginMutations(projectId);
  const { service } = view;
  const otherServiceIds = view.services.map((entry) => entry.id).filter((id) => id !== service.id);
  const active = view.plugins.filter((row) => row.on);
  const available = view.plugins.filter((row) => !row.on);

  const setOn = async (row: ServicePluginRow, on: boolean) => {
    const selected = view.plugins
      .filter((entry) => (entry.id === row.id ? on : entry.on))
      .map((entry) => entry.id);
    const { updates } = scopeUpdates({ plugins: view.plugins, selected, serviceId: service.id, otherServiceIds });
    try {
      for (const scope of updates) {
        await update.mutateAsync({ pluginId: scope.pluginId, data: { serviceIds: scope.serviceIds } });
      }
      toast.success(
        translate("serviceDetail", on ? "plugins.enabled" : "plugins.disabled", {
          plugin: row.name,
          service: service.name,
        }),
      );
    } catch (e) {
      toast.error(apiErrorMessage(e, "ERR_CLIENT_PLUGIN_SAVE_FAILED"));
    }
  };

  return (
    <div className={styles.pluginsTab}>
      <section className={styles.pluginSection}>
        <div className={styles.sectionHeader}>
          <h2 className={shared.cardTitle}>{t("plugins.active")}</h2>
          <span className={shared.cardCount}>{active.length}</span>
          <Link href={ROUTES.projectPlugins(projectRef)} className={`${shared.link} ${shared.pushRight}`}>
            {t("plugins.browse")}
          </Link>
        </div>
        <div className={shared.card}>
          {active.map((row) => {
            const locked = !canDeselect(row, otherServiceIds);
            return (
              <div key={row.id} className={styles.pluginRow} title={row.name}>
                <span className={styles.pluginMark}>{row.name[0]}</span>
                <span className={shared.cellStack}>
                  <span className={styles.pluginName}>{row.name}</span>
                  <span className={styles.pluginMeta}>{meta(row)}</span>
                </span>
                <span className={styles.pluginAdds}>{row.description}</span>
                <span className={styles.pluginActions}>
                  {row.update && (
                    <span className={styles.updateBadge}>{t("plugins.available", { version: row.update })}</span>
                  )}
                  <Link href={ROUTES.projectPlugin(projectRef, row.id)} className={shared.link}>
                    {t("plugins.configure")}
                  </Link>
                </span>
                <span
                  title={
                    locked ? t("plugins.locked") : t("plugins.turnOff", { service: service.name })
                  }>
                  <Switch
                    checked
                    disabled={locked || update.isPending}
                    aria-label={t("plugins.switch", { plugin: row.name, service: service.name })}
                    onChange={() => setOn(row, false)}
                  />
                </span>
              </div>
            );
          })}
          {active.length === 0 && (
            <p className={styles.quietBlock}>
              {t("plugins.noneActive")}
            </p>
          )}
        </div>
      </section>

      <section className={styles.pluginSection}>
        <div className={styles.sectionHeader}>
          <h2 className={shared.cardTitle}>{t("plugins.installed")}</h2>
          <span className={shared.cardCount}>{available.length}</span>
        </div>
        {available.length === 0 ? (
          <p className={shared.quiet}>{t("plugins.allRunning")}</p>
        ) : (
          <div className={styles.pluginGrid}>
            {available.map((row) => (
              <div key={row.id} className={styles.pluginCard} title={row.name}>
                <span className={styles.pluginCardHead}>
                  <span className={styles.pluginMarkSmall}>{row.name[0]}</span>
                  <span className={styles.pluginName}>{row.name}</span>
                </span>
                <span className={styles.pluginCardText}>{row.description}</span>
                <button
                  type="button"
                  className={`${shared.buttonSmall} ${styles.enableButton}`}
                  disabled={update.isPending}
                  onClick={() => setOn(row, true)}>
                  <span className={shared.ellipsis}>{t("plugins.enableOn", { service: service.name })}</span>
                </button>
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
