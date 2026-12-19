"use client";

import { useState, type ReactNode } from "react";
import Link from "next/link";
import { TriangleAlert } from "lucide-react";
import { useT } from "@/i18n";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import type { AttentionItem } from "../../model";
import type { ServiceActions, ServiceTab } from "../shared";
import OverviewCard from "./OverviewCard";
import styles from "./OverviewTab.module.scss";
import shared from "../shared/shared.module.scss";

export const ATTENTION_PREVIEW = 2;

type RowProps = { item: AttentionItem; projectRef: ProjectRef; actions: ServiceActions };

function Row({ text, action }: { text: ReactNode; action: ReactNode }) {
  return (
    <div className={styles.attentionRow}>
      <TriangleAlert size={13} className={styles.attentionIcon} aria-hidden />
      <span className={styles.attentionText}>{text}</span>
      {action}
    </div>
  );
}

function AttentionRow({ item, projectRef, actions }: RowProps) {
  const t = useT("serviceDetail");
  const toTab = (label: string, tab: ServiceTab) => (
    <button type="button" className={styles.attentionAction} onClick={() => actions.goTab(tab)}>
      {label}
    </button>
  );
  const toPage = (label: string, href: string) => (
    <Link href={href} className={styles.attentionAction}>
      {label}
    </Link>
  );

  switch (item.kind) {
    case "variable":
      return (
        <Row
          text={
            <>
              {t.rich("attention.noValue", {
                code: () => <span className={styles.code}>{item.key}</span>,
              })}
            </>
          }
          action={toPage(t("attention.set"), ROUTES.projectEnvironmentVariable(projectRef, item.key))}
        />
      );
    case "variables":
      return (
        <Row
          text={t("attention.variables", { count: item.count })}
          action={toTab(t("attention.set"), "vars")}
        />
      );
    case "descriptions":
      return (
        <Row
          text={t("attention.descriptions", { count: item.count })}
          action={toTab(t("attention.review"), "endpoints")}
        />
      );
    case "plugin":
      return (
        <Row
          text={t("attention.available", { name: item.name, version: item.version })}
          action={toPage(t("attention.update"), ROUTES.projectPlugin(projectRef, item.pluginId))}
        />
      );
    case "events":
      return (
        <Row
          text={t("attention.events", { count: item.count })}
          action={toTab(t("attention.view"), "events")}
        />
      );
  }
}

type Props = { attention: AttentionItem[]; projectRef: ProjectRef; actions: ServiceActions };

export default function AttentionCard({ attention, projectRef, actions }: Props) {
  const t = useT("serviceDetail");
  const [expanded, setExpanded] = useState(false);
  const visible = expanded ? attention : attention.slice(0, ATTENTION_PREVIEW);

  return (
    <OverviewCard label={t("attention.title")}>
      <OverviewCard.Header title={t("attention.title")} count={attention.length} />
      {attention.length === 0 && <p className={shared.quiet}>{t("attention.nothing")}</p>}
      {visible.map((item, index) => (
        <AttentionRow key={`${item.kind}-${index}`} item={item} projectRef={projectRef} actions={actions} />
      ))}
      {attention.length > ATTENTION_PREVIEW && (
        <button type="button" className={styles.attentionMore} onClick={() => setExpanded((value) => !value)}>
          {expanded
            ? t("attention.less")
            : t("attention.more", { count: attention.length - ATTENTION_PREVIEW })}
        </button>
      )}
    </OverviewCard>
  );
}
