"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { ArrowUpRight, Check, Loader2 } from "lucide-react";
import { useT, type Translate } from "@/i18n";
import type { RecommendedPlugin } from "../../pluginRecommendations";
import styles from "./PluginRecommendations.module.scss";

export type AddStatus = "idle" | "pending" | "added";

export type PluginAdder = {
  readStatus: (pluginId: string) => AddStatus;
  add: (plugin: RecommendedPlugin) => void;
};

export type PluginLinks = { catalog: string; plugin: (pluginId: string) => string };

export const formatAdds = (adds: RecommendedPlugin["adds"], t: Translate<"dataTypePlugins">): string =>
  [
    adds.styles.length > 0 && t("adds.styles", { count: adds.styles.length, styles: adds.styles.join(", ") }),
    adds.fieldTypes.length > 0 &&
      t("adds.fieldTypes", { count: adds.fieldTypes.length, types: adds.fieldTypes.join(", ") }),
    adds.rules > 0 && t("adds.rules", { count: adds.rules }),
  ]
    .filter(Boolean)
    .join(" · ");

export function PluginName({ plugin, links }: { plugin: RecommendedPlugin; links?: PluginLinks }) {
  const t = useT("dataTypePlugins");
  if (!links) return <span className={styles.name}>{plugin.name}</span>;
  return (
    <Link
      href={links.plugin(plugin.id)}
      target="_blank"
      rel="noopener"
      className={styles.name}
      aria-label={t("newTab", { label: plugin.name })}
      title={t("newTab", { label: plugin.name })}>
      {plugin.name}
    </Link>
  );
}

export function StatePill({ state }: { state: "inUse" | "installed" | "added" }) {
  const t = useT("dataTypePlugins");
  const done = state !== "installed";
  return (
    <span className={`${styles.pill} ${done ? styles.pillDone : ""}`}>
      {done && <Check size={12} aria-hidden="true" />}
      {t(`state.${state}`)}
    </span>
  );
}

interface AddActionProps {
  plugin: RecommendedPlugin;
  adder: PluginAdder;
}

// One action per row: the state when the plugin is there, else the Add button.
export function AddAction({ plugin, adder }: AddActionProps) {
  const t = useT("dataTypePlugins");
  const status = adder.readStatus(plugin.id);
  const pillRef = useRef<HTMLSpanElement>(null);
  const returnFocus = useRef(false);

  // The button leaves once the plugin is added; keyboard focus moves to the pill that replaces it.
  useEffect(() => {
    if (status !== "added" || !returnFocus.current) return;
    returnFocus.current = false;
    pillRef.current?.focus();
  }, [status]);

  if (plugin.state !== "available") return <StatePill state={plugin.state} />;
  if (status === "added") {
    return (
      <span ref={pillRef} tabIndex={-1} className={styles.focusTarget}>
        <StatePill state="added" />
      </span>
    );
  }

  const pending = status === "pending";
  return (
    <button
      type="button"
      className={styles.addButton}
      aria-label={t(pending ? "addingNamed" : "addNamed", { name: plugin.name })}
      aria-disabled={pending || undefined}
      aria-busy={pending || undefined}
      onClick={() => {
        if (pending) return;
        returnFocus.current = true;
        adder.add(plugin);
      }}>
      <span className={pending ? styles.reservedLabel : undefined}>{t("add")}</span>
      {pending && <Loader2 size={13} className={styles.spinner} aria-hidden="true" />}
    </button>
  );
}

export function BrowseLink({ href, label, compact = false }: { href: string; label: string; compact?: boolean }) {
  const t = useT("dataTypePlugins");
  return (
    <Link
      href={href}
      target="_blank"
      rel="noopener"
      className={`${styles.browse} ${compact ? styles.browseCompact : ""}`}
      aria-label={t("newTab", { label })}>
      {label}
      <ArrowUpRight size={13} aria-hidden="true" />
    </Link>
  );
}
