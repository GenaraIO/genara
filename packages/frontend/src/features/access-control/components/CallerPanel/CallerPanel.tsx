"use client";

import { useState } from "react";
import { Checkbox, Tabs, Textbox } from "@/components/ui";
import { GroupChevron, MethodBadge, useCollapsedGroups } from "@/features/service-detail";
import { useT } from "@/i18n";
import type { AccessMatrixActor, AccessMatrixResponse } from "@core/schemas/access-control";
import type { SetAccess } from "../../hooks";
import {
  callerGroups,
  callerLabel,
  countAllowed,
  isAllowed,
  isAuthenticated,
  isRole,
  isWorld,
  reachableEndpoints,
  type CallerFilter,
  type CallerGroup,
} from "../../model";
import shared from "../shared/shared.module.scss";
import styles from "./CallerPanel.module.scss";

interface CallerPanelProps {
  data: AccessMatrixResponse;
  allowed: Map<string, boolean>;
  caller: AccessMatrixActor;
  onSet: SetAccess;
}

const FILTERS: CallerFilter[] = ["all", "allowed", "blocked"];

export default function CallerPanel({ data, allowed, caller, onSet }: CallerPanelProps) {
  const t = useT("access");
  const label = callerLabel(caller);
  const endpoints = (count: number) => t("scale.endpoints", { count });
  const [query, setQuery] = useState("");
  const [filter, setFilter] = useState<CallerFilter>("all");

  const reachable = reachableEndpoints(data, caller);
  const granted = countAllowed(reachable, caller, allowed);
  const groups = callerGroups(data, caller, allowed, { query, filter });
  const groupsUi = useCollapsedGroups(groups.map((group) => group.serviceId));
  const world = isWorld(caller);
  const worldActor = world ? undefined : data.actors.find(isWorld);
  const ownCount = data.endpoints.length - reachable.length;
  const searching = query.trim() !== "";
  const counts: Record<CallerFilter, number> = {
    all: reachable.length,
    allowed: granted,
    blocked: reachable.length - granted,
  };

  return (
    <section className={styles.panel} aria-label={t("panel.label", { caller: label })}>
      <header className={styles.header}>
        <div className={styles.titleRow}>
          <h2 className={styles.title} title={label}>
            {label}
          </h2>
          <span className={styles.verb}>{world ? t("panel.canReach") : t("panel.mayCall")}</span>
          <span className={styles.summary}>
            {t("panel.summary", { granted, endpoints: endpoints(reachable.length) })}
          </span>
        </div>
        {world && (
          <p className={styles.note}>
            {t("panel.worldNote")}
          </p>
        )}
        {isRole(caller) && <p className={styles.note}>{t("panel.roleNote")}</p>}
        {isAuthenticated(caller) && <p className={styles.note}>{t("panel.authenticatedNote")}</p>}
        <div className={styles.toolbar}>
          <Textbox.SearchField
            className={styles.search}
            value={query}
            maxLength={200}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t("panel.search")}
            aria-label={t("panel.search")}
          />
          <Tabs value={filter} onValueChange={(value) => setFilter(value as CallerFilter)}>
            <Tabs.List label={t("panel.filter")}>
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
          <Group
            key={group.serviceId}
            group={group}
            caller={caller}
            allowed={allowed}
            worldActor={worldActor}
            open={searching || groupsUi.isOpen(group.serviceId)}
            canToggle={!searching}
            onToggle={() => groupsUi.toggle(group.serviceId)}
            onSet={onSet}
          />
        ))}
        {groups.length === 0 && (
          <p className={shared.empty}>{searching ? t("panel.noMatch", { query: query.trim() }) : t("panel.emptyFilter")}</p>
        )}
        {caller.type === "SERVICE" && ownCount > 0 && (
          <p className={styles.ownNote}>
            {t("panel.own", { endpoints: endpoints(ownCount), caller: label })}
          </p>
        )}
      </div>
    </section>
  );
}

interface GroupProps {
  group: CallerGroup;
  caller: AccessMatrixActor;
  allowed: Map<string, boolean>;
  worldActor: AccessMatrixActor | undefined;
  open: boolean;
  canToggle: boolean;
  onToggle: () => void;
  onSet: SetAccess;
}

function Group({ group, caller, allowed, worldActor, open, canToggle, onToggle, onSet }: GroupProps) {
  const t = useT("access");
  const ids = group.endpoints.map((endpoint) => endpoint.id);

  return (
    <section className={styles.group} aria-label={group.serviceName}>
      <div className={styles.groupHead}>
        <button
          type="button"
          className={styles.groupToggle}
          aria-expanded={open}
          disabled={!canToggle}
          title={group.serviceName}
          onClick={onToggle}>
          <GroupChevron open={open} />
          <span className={styles.checkSlot} />
          <span className={styles.groupName}>{group.serviceName}</span>
          <span className={group.granted > 0 ? styles.groupCount : `${styles.groupCount} ${styles.groupCountNone}`}>
            {t("panel.groupCount", { granted: group.granted, total: group.endpoints.length })}
          </span>
        </button>
        <Checkbox className={styles.groupCheck}>
          <Checkbox.Input
            checked={group.state === "all"}
            indeterminate={group.state === "some"}
            onChange={() => onSet(ids, caller, group.state !== "all")}
            aria-label={t("panel.groupLabel", { caller: callerLabel(caller), service: group.serviceName })}
          />
          <Checkbox.Indicator />
        </Checkbox>
      </div>

      {open &&
        group.visible.map((endpoint) => {
          const on = isAllowed(allowed, endpoint, caller);
          const isPublic = worldActor !== undefined && isAllowed(allowed, endpoint, worldActor);
          return (
            <Checkbox key={endpoint.id} className={styles.row}>
              <Checkbox.Input checked={on} onChange={() => onSet([endpoint.id], caller, !on)} />
              <Checkbox.Indicator />
              <MethodBadge method={endpoint.method} />
              <span className={on ? styles.path : `${styles.path} ${styles.pathOff}`} title={endpoint.path}>
                {endpoint.path}
              </span>
              {isPublic && <span className={shared.tag}>{t("public")}</span>}
            </Checkbox>
          );
        })}
    </section>
  );
}
