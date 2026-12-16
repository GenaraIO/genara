"use client";

import { useMemo, useState } from "react";
import { Code, Plus } from "lucide-react";
import { useT } from "@/i18n";
import { formatRelativeTime } from "@/utils/dateTime/time-formater";
import type { ProjectRef } from "@/utils/routes";
import { groupEndpoints, matchesEndpoint } from "../../model";
import type { ServiceView } from "../../useServiceView";
import { EmptyTab, GroupChevron, MethodBadge, MethodFilters, useCollapsedGroups, type MethodFilter } from "../shared";
import type { ServiceActions } from "../shared";
import styles from "./EndpointsTab.module.scss";
import shared from "../shared/shared.module.scss";

type Props = { view: ServiceView; projectRef: ProjectRef; actions: ServiceActions };

export default function EndpointsTab({ view, actions }: Props) {
  const t = useT("serviceDetail");
  const [query, setQuery] = useState("");
  const [method, setMethod] = useState<MethodFilter>("ALL");
  const rows = view.endpoints;
  const allGroups = useMemo(() => groupEndpoints(rows), [rows]);
  const groupsUi = useCollapsedGroups(allGroups.map((group) => group.name));

  if (rows.length === 0) {
    return (
      <EmptyTab
        icon={<Code size={20} strokeWidth={1.6} />}
        title={t("endpointsTab.emptyTitle")}
        text={t("endpointsTab.emptyText")}
        example={t("endpointsTab.example")}>
        <button type="button" className={shared.buttonPrimary} onClick={actions.newEndpoint}>
          <Plus size={12} strokeWidth={2.2} />
          {t("endpointsTab.add")}
        </button>
      </EmptyTab>
    );
  }

  const filtered = rows.filter(
    (row) => (method === "ALL" || row.endpoint.method === method) && matchesEndpoint(row, query),
  );
  const groups = groupEndpoints(filtered);

  return (
    <div className={shared.tabStack}>
      <div className={shared.toolbar}>
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("modal.searchEndpoints")}
          aria-label={t("endpointsTab.search")}
          className={`${shared.searchInput} ${styles.toolbarSearch}`}
        />
        <MethodFilters rows={rows} value={method} onChange={setMethod} />
        <span className={shared.toolbarCount}>
          {t("list.of", { shown: filtered.length, total: rows.length })}
        </span>
        <button type="button" className={shared.linkButton} onClick={groupsUi.toggleAll}>
          {groupsUi.toggleAllLabel}
        </button>
      </div>

      <div className={shared.tableCard} role="table" aria-label={t("tabs.endpoints")}>
        <div className={`${shared.tableHead} ${styles.endpointGrid}`} role="row">
          <span role="columnheader">{t("endpointsTab.method")}</span>
          <span role="columnheader">{t("endpointsTab.path")}</span>
          <span role="columnheader">{t("endpointsTab.request")}</span>
          <span role="columnheader">{t("endpointsTab.response")}</span>
          <span role="columnheader" className={shared.alignRight}>
            {t("endpointsTab.changed")}
          </span>
        </div>
        {groups.map((group) => {
          const open = groupsUi.isOpen(group.name);
          return (
            <div key={group.name} role="rowgroup">
              <button
                type="button"
                className={shared.groupHeader}
                aria-expanded={open}
                title={group.name}
                onClick={() => groupsUi.toggle(group.name)}>
                <GroupChevron open={open} />
                <span className={shared.groupName}>{group.name}</span>
                <span className={shared.groupCount}>{group.rows.length}</span>
              </button>
              {open &&
                group.rows.map((row) => (
                  <button
                    key={row.endpoint.id}
                    type="button"
                    role="row"
                    className={`${shared.tableRow} ${styles.endpointGrid} ${shared.rowTall}`}
                    title={row.endpoint.path}
                    onClick={() => actions.openEndpoint(row.endpoint)}>
                    <MethodBadge method={row.endpoint.method} />
                    <span className={shared.cellStack}>
                      <span className={shared.pathText}>{row.endpoint.path}</span>
                      <span className={row.described ? shared.pathDescription : shared.pathDescriptionMissing}>
                        {row.described ? row.endpoint.description : t("list.noDescription")}
                      </span>
                    </span>
                    <span className={shared.cellMono} title={row.request}>
                      {row.request}
                    </span>
                    <span className={shared.cellMono} title={row.response}>
                      {row.response}
                    </span>
                    <span className={`${shared.cellMuted} ${shared.alignRight}`}>
                      {formatRelativeTime(row.endpoint.updatedAt)}
                    </span>
                  </button>
                ))}
            </div>
          );
        })}
        {filtered.length === 0 && <div className={shared.tableEmpty}>{t("endpointsTab.noMatch")}</div>}
      </div>
    </div>
  );
}
