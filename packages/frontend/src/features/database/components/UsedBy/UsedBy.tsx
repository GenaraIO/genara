"use client";

import { useConnections } from "@/features/graph/hooks";
import { useState, type ReactNode } from "react";
import Link from "next/link";
import { GitBranch, Search } from "lucide-react";
import { Tabs, Textbox } from "@/components/ui";
import type { ResourceKind, ResourceResponse } from "@core/schemas/resource";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import { serviceUsages, usageCounts, type ServiceUsage, type UsageCard } from "../../model";
import { useT } from "@/i18n";
import styles from "./UsedBy.module.scss";

type Props = {
  projectId: string;
  projectRef: ProjectRef;
  kind: ResourceKind;
  resource: ResourceResponse;
  services: { id: string; name: string }[];
};

// Beyond this many services the cards stop fitting on a screen and become one compact table.
const CARD_LIMIT = 4;

type Filter = "all" | "write" | "read";

const accessKey = (level: ServiceUsage["level"]) =>
  level === "readwrite" ? "usedBy.readWrite" : "usedBy.readOnly";

export default function UsedBy({ projectId, projectRef, kind, resource, services }: Props) {
  const t = useT("database");
  const { data: connections = [] } = useConnections(projectId, { of: resource.id });
  const usages = serviceUsages({ resource, services, connections });

  if (usages.length === 0) {
    return (
      <div className={styles.nobody}>
        <div>
          <p className={styles.nobodyTitle}>{t("nobody.title")}</p>
          <p className={styles.hint}>{t("nobody.database")}</p>
        </div>
        <Link className="secondary-button medium-button" href={ROUTES.projectConnections(projectRef)}>
          {t("nobody.open")}
        </Link>
      </div>
    );
  }

  return (
    <div className={styles.usedBy}>
      {usages.length > CARD_LIMIT ? <UsageTable usages={usages} projectRef={projectRef} /> : <UsageCards usages={usages} projectRef={projectRef} />}
      <p className={styles.hint}>{t("usedBy.hint")}</p>
    </div>
  );
}

type UsageCardsProps = { usages: UsageCard[]; projectRef: ProjectRef; renderAction?: (usage: UsageCard) => ReactNode };

export function UsageCards({ usages, projectRef, renderAction }: UsageCardsProps) {
  const t = useT("database");
  return (
    <div className={styles.cards}>
      {usages.map((usage) => (
        <section key={usage.serviceId} className={styles.card} aria-label={usage.serviceName}>
          <header className={styles.cardHead}>
            <span className={styles.service} title={usage.serviceName}>
              {usage.serviceName}
            </span>
            {usage.level && (
              <span className={usage.level === "readwrite" ? styles.badgeWrite : styles.badgeRead}>
                {t(accessKey(usage.level))}
              </span>
            )}
            {renderAction?.(usage)}
          </header>
          <ul className={styles.steps}>
            {usage.steps.map((step) => (
              <li key={`${step.flowId ?? "none"}-${step.step ?? ""}`} className={styles.step}>
                <GitBranch size={14} className={styles.stepIcon} />
                <Link
                  className={styles.stepText}
                  href={step.flowId ? ROUTES.projectFlow(projectRef, step.flowId) : ROUTES.projectConnections(projectRef)}
                  title={[step.flowName ?? t("usedBy.noFlow"), step.step].filter(Boolean).join(" › ")}
                >
                  {step.flowName ?? t("usedBy.noFlow")}
                  {step.step && (
                    <>
                      <span className={styles.chevron} aria-hidden>
                        ›
                      </span>
                      {step.step}
                    </>
                  )}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ))}
    </div>
  );
}

function UsageTable({ usages, projectRef }: { usages: ServiceUsage[]; projectRef: ProjectRef }) {
  const t = useT("database");
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const counts = usageCounts(usages);
  const needle = query.trim().toLowerCase();
  const visible = usages
    .filter((usage) => filter === "all" || (filter === "write") === (usage.level === "readwrite"))
    .filter(
      (usage) =>
        !needle ||
        [usage.serviceName, ...usage.steps.flatMap((step) => [step.flowName ?? "", step.step ?? ""])].some((text) => text.toLowerCase().includes(needle)),
    );
  const filters: { value: Filter; label: string; count: number }[] = [
    { value: "all", label: t("usedBy.all"), count: usages.length },
    { value: "write", label: t("usedBy.write"), count: counts.write },
    { value: "read", label: t("usedBy.read"), count: counts.read },
  ];

  return (
    <>
      <div className={styles.toolbar}>
        <Tabs value={filter} onValueChange={(value) => setFilter(value as Filter)}>
          <Tabs.List label={t("usedBy.access")} size="sm">
            {filters.map((entry) => (
              <Tabs.Tab key={entry.value} value={entry.value}>
                {entry.label} {entry.count}
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs>
        <Textbox.Root className={styles.search}>
          <Textbox.InputWrapper className="input-secondary">
            <Search size={14} aria-hidden="true" />
            <Textbox.Input
              aria-label={t("usedBy.search")}
              placeholder={t("usedBy.search")} value={query} onChange={(e) => setQuery(e.target.value)} />
          </Textbox.InputWrapper>
        </Textbox.Root>
      </div>
      <div className={styles.table} role="table" aria-label={t("usedBy.services")}>
        <div className={styles.headRow} role="row">
          <span role="columnheader">{t("usedBy.service")}</span>
          <span role="columnheader">{t("usedBy.access")}</span>
          <span role="columnheader">{t("usedBy.grantedBy")}</span>
        </div>
        {visible.map((usage) => {
          const flowIds = [...new Set(usage.steps.flatMap((step) => (step.flowId ? [step.flowId] : [])))];
          return (
            <div key={usage.serviceId} className={styles.row} role="row">
              <span role="cell" className={styles.service} title={usage.serviceName}>
                {flowIds[0] ? (
                  <Link className={styles.rowLink} href={ROUTES.projectFlow(projectRef, flowIds[0])}>
                    {usage.serviceName}
                  </Link>
                ) : (
                  usage.serviceName
                )}
              </span>
              <span role="cell">
                <span className={usage.level === "readwrite" ? styles.badgeWrite : styles.badgeRead}>
                  {t(accessKey(usage.level))}
                </span>
              </span>
              <span role="cell" className={styles.granted} title={[...new Set(usage.steps.flatMap((step) => (step.flowName ? [step.flowName] : [])))].join(", ")}>
                {t("usedBy.flows", { count: flowIds.length })}
              </span>
            </div>
          );
        })}
        {visible.length === 0 && <p className={styles.noMatch}>{t("usedBy.noMatch")}</p>}
      </div>
    </>
  );
}
