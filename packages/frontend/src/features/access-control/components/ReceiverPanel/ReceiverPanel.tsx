"use client";

import { useState } from "react";
import { Checkbox, Tabs, Textbox } from "@/components/ui";
import { GroupChevron, MethodBadge, useCollapsedGroups } from "@/features/service-detail";
import { useT } from "@/i18n";
import type { AccessMatrixActor, AccessMatrixEndpoint } from "@core/schemas/access-control";
import type { SetAccess } from "../../hooks";
import {
  buildReceiverGroups,
  callerLabel,
  isAllowed,
  isAuthenticated,
  isRole,
  isWorld,
  listCallersOf,
  type CallerFilter,
  type ReceiverGroup,
} from "../../model";
import shared from "../shared/shared.module.scss";
import styles from "../CallerPanel/CallerPanel.module.scss";

interface ReceiverPanelProps {
  serviceName: string;
  endpoints: AccessMatrixEndpoint[];
  callers: AccessMatrixActor[];
  allowed: Map<string, boolean>;
  onSet: SetAccess;
}

const FILTERS: CallerFilter[] = ["all", "allowed", "blocked"];

const describeCaller = (caller: AccessMatrixActor): "list.outside" | "list.role" | "list.token" | "list.actor" | null => {
  if (isWorld(caller)) return "list.outside";
  if (isRole(caller)) return "list.role";
  if (isAuthenticated(caller)) return "list.token";
  return caller.type === "NAMED_ACTOR" ? "list.actor" : null;
};

export default function ReceiverPanel({ serviceName, endpoints, callers, allowed, onSet }: ReceiverPanelProps) {
  const t = useT("access");
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CallerFilter>("all");

  const groups = buildReceiverGroups(endpoints, callers, allowed, { query, filter });
  const groupsUi = useCollapsedGroups(groups.map((group) => group.endpoint.id));
  const searching = query.trim() !== "";
  const pairs = endpoints.flatMap((endpoint) => listCallersOf(callers, endpoint).map((caller) => ({ endpoint, caller })));
  const granted = pairs.filter(({ endpoint, caller }) => isAllowed(allowed, endpoint, caller)).length;
  const counts: Record<CallerFilter, number> = { all: pairs.length, allowed: granted, blocked: pairs.length - granted };

  return (
    <section className={styles.panel} aria-label={t("receiverPanel.label", { service: serviceName })}>
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h2 className={styles.title} title={serviceName}>
            {serviceName}
          </h2>
          <span className={styles.verb}>{t("receiverPanel.verb")}</span>
          <span className={styles.summary}>{t("receiverPanel.summary", { granted, total: pairs.length })}</span>
        </div>
        <div className={styles.toolbar}>
          <Textbox.SearchField
            className={styles.search}
            value={query}
            maxLength={200}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("receiverPanel.search")}
            aria-label={t("receiverPanel.search")}
          />
          <Tabs value={filter} onValueChange={(value) => setFilter(value as CallerFilter)}>
            <Tabs.List label={t("receiverPanel.filter")}>
              {FILTERS.map((value) => (
                <Tabs.Tab key={value} value={value}>
                  {t(`filter.${value}`)}
                  <Tabs.Count>{counts[value]}</Tabs.Count>
                </Tabs.Tab>
              ))}
            </Tabs.List>
          </Tabs>
          {!searching && groups.length > 0 && (
            <button type="button" className={`${shared.linkButton} ${styles.toggleAll}`} onClick={groupsUi.toggleAll}>
              {groupsUi.toggleAllLabel}
            </button>
          )}
        </div>
      </header>

      <div className={styles.body}>
        {groups.map((group) => (
          <EndpointGroup
            key={group.endpoint.id}
            group={group}
            allowed={allowed}
            open={searching || groupsUi.isOpen(group.endpoint.id)}
            canToggle={!searching}
            onToggle={() => groupsUi.toggle(group.endpoint.id)}
            onSet={onSet}
          />
        ))}
        {groups.length === 0 && (
          <p className={shared.empty}>{searching ? t("panel.noMatch", { query: query.trim() }) : t("panel.emptyFilter")}</p>
        )}
      </div>
    </section>
  );
}

interface EndpointGroupProps {
  group: ReceiverGroup;
  allowed: Map<string, boolean>;
  open: boolean;
  canToggle: boolean;
  onToggle: () => void;
  onSet: SetAccess;
}

function EndpointGroup({ group, allowed, open, canToggle, onToggle, onSet }: EndpointGroupProps) {
  const t = useT("access");
  const { endpoint } = group;

  return (
    <section className={styles.group} aria-label={`${endpoint.method} ${endpoint.path}`}>
      <div className={styles.groupHead}>
        <button
          type="button"
          className={styles.groupToggle}
          aria-expanded={open}
          disabled={!canToggle}
          title={endpoint.path}
          onClick={onToggle}>
          <GroupChevron open={open} />
          <MethodBadge method={endpoint.method} />
          <span className={styles.groupName}>{endpoint.path}</span>
          <span className={group.granted > 0 ? styles.groupCount : `${styles.groupCount} ${styles.groupCountNone}`}>
            {t("receiverPanel.groupCount", { granted: group.granted, total: group.total })}
          </span>
        </button>
      </div>

      {open &&
        group.visible.map((caller) => {
          const on = isAllowed(allowed, endpoint, caller);
          const tag = describeCaller(caller);
          return (
            <Checkbox key={`${caller.type}:${caller.ref}`} className={styles.row}>
              <Checkbox.Input checked={on} onChange={() => onSet([endpoint.id], caller, !on)} />
              <Checkbox.Indicator />
              <Checkbox.Label className={styles.callerName}>{callerLabel(caller)}</Checkbox.Label>
              {tag && <span className={shared.tag}>{t(tag)}</span>}
            </Checkbox>
          );
        })}
    </section>
  );
}
