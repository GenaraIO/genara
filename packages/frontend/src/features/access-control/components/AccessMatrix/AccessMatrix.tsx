"use client";

import { Fragment, useState } from "react";
import { Checkbox, Textbox } from "@/components/ui";
import { useT } from "@/i18n";
import { GroupChevron, MethodBadge } from "@/features/service-detail";
import type { AccessMatrixActor, AccessMatrixEndpoint, AccessMatrixResponse } from "@core/schemas/access-control";
import type { SetAccess } from "../../hooks";
import {
  actorKey,
  callerLabel,
  countAllowed,
  groupState,
  isAllowed,
  isRole,
  isWorld,
  ownsEndpoint,
  reachableEndpoints,
  serviceGroups,
  type ServiceGroup,
} from "../../model";
import shared from "../shared/shared.module.scss";
import styles from "./AccessMatrix.module.scss";

interface AccessMatrixProps {
  data: AccessMatrixResponse;
  allowed: Map<string, boolean>;
  callers: AccessMatrixActor[];
  onSet: SetAccess;
  onOpenCaller: (caller: AccessMatrixActor) => void;
}

const ownsGroup = (caller: AccessMatrixActor, group: ServiceGroup) =>
  caller.type === "SERVICE" && caller.ref === group.serviceId;

export default function AccessMatrix({ data, allowed, callers, onSet, onOpenCaller }: AccessMatrixProps) {
  const t = useT("access");
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const groups = serviceGroups(data, query);
  const searching = query.trim() !== "";
  const anyOpen = expanded.size > 0;
  const toggle = (serviceId: string) =>
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(serviceId)) next.delete(serviceId);
      else next.add(serviceId);
      return next;
    });
  const toggleAll = () =>
    setExpanded(anyOpen ? new Set() : new Set(groups.map((group) => group.serviceId)));

  return (
    <div className={styles.matrix}>
      <div className={styles.toolbar}>
        <Textbox.SearchField
          className={styles.search}
          value={query}
          maxLength={200}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("matrix.search")}
          aria-label={t("matrix.search")}
        />
        <span className={styles.hint}>
          {t("matrix.hint")}
        </span>
        {!searching && (
          <button type="button" className={`${shared.linkButton} ${styles.toggleAll}`} onClick={toggleAll}>
            {anyOpen ? t("collapseAll") : t("expandAll")}
          </button>
        )}
      </div>

      <div className={styles.scroll}>
        {groups.length === 0 ? (
          <p className={shared.empty}>{t("matrix.noMatch")}</p>
        ) : (
          <table className={styles.table}>
            <thead>
              <tr>
                <th scope="col" className={styles.corner}>
                  {t("matrix.corner")}
                </th>
                {callers.map((caller) => (
                  <CallerHeader
                    key={actorKey(caller)}
                    caller={caller}
                    granted={countAllowed(reachableEndpoints(data, caller), caller, allowed)}
                    onOpen={() => onOpenCaller(caller)}
                  />
                ))}
              </tr>
            </thead>
            <tbody>
              {groups.map((group) => {
                const open = searching || expanded.has(group.serviceId);
                return (
                  <Fragment key={group.serviceId}>
                    <GroupRow
                      group={group}
                      callers={callers}
                      allowed={allowed}
                      open={open}
                      canToggle={!searching}
                      onToggle={() => toggle(group.serviceId)}
                      onSet={onSet}
                    />
                    {open &&
                      group.endpoints.map((endpoint) => (
                        <EndpointRow
                          key={endpoint.id}
                          endpoint={endpoint}
                          callers={callers}
                          allowed={allowed}
                          onSet={onSet}
                        />
                      ))}
                  </Fragment>
                );
              })}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}

function CallerHeader({ caller, granted, onOpen }: { caller: AccessMatrixActor; granted: number; onOpen: () => void }) {
  const t = useT("access");
  const label = callerLabel(caller);
  return (
    <th scope="col" className={styles.callerHead}>
      <button type="button" className={styles.callerButton} title={t("matrix.edit", { caller: label })} onClick={onOpen}>
        <span className={styles.callerName}>{label}</span>
        {isRole(caller) && <span className={styles.callerKind}>{t("list.role")}</span>}
        <span className={styles.callerCount}>
          {t(isWorld(caller) ? "count.public" : "count.allowed", { count: granted })}
        </span>
      </button>
    </th>
  );
}

interface GroupRowProps {
  group: ServiceGroup;
  callers: AccessMatrixActor[];
  allowed: Map<string, boolean>;
  open: boolean;
  canToggle: boolean;
  onToggle: () => void;
  onSet: SetAccess;
}

function GroupRow({ group, callers, allowed, open, canToggle, onToggle, onSet }: GroupRowProps) {
  const t = useT("access");
  const ids = group.endpoints.map((endpoint) => endpoint.id);
  const total = group.endpoints.length;

  return (
    <tr className={styles.groupRow}>
      <th scope="rowgroup" className={styles.groupCell}>
        <button
          type="button"
          className={styles.groupToggle}
          aria-expanded={open}
          disabled={!canToggle}
          title={group.serviceName}
          onClick={onToggle}>
          <GroupChevron open={open} />
          <span className={styles.groupName}>{group.serviceName}</span>
          <span className={styles.groupCount}>{total}</span>
        </button>
      </th>
      {callers.map((caller) => {
        if (ownsGroup(caller, group)) return <OwnCell key={actorKey(caller)} />;
        const state = groupState(group.endpoints, caller, allowed);
        const granted = countAllowed(group.endpoints, caller, allowed);
        return (
          <td key={actorKey(caller)} className={styles.cell}>
            <Checkbox className={styles.groupCheck}>
              <Checkbox.Input
                checked={state === "all"}
                indeterminate={state === "some"}
                onChange={() => onSet(ids, caller, state !== "all")}
                aria-label={t("matrix.groupLabel", { caller: callerLabel(caller), service: group.serviceName })}
              />
              <Checkbox.Indicator />
              {state === "some" && (
                <span className={styles.partial}>
                  {granted}/{total}
                </span>
              )}
            </Checkbox>
          </td>
        );
      })}
    </tr>
  );
}

interface EndpointRowProps {
  endpoint: AccessMatrixEndpoint;
  callers: AccessMatrixActor[];
  allowed: Map<string, boolean>;
  onSet: SetAccess;
}

function EndpointRow({ endpoint, callers, allowed, onSet }: EndpointRowProps) {
  const t = useT("access");
  return (
    <tr>
      <th scope="row" className={styles.endpointCell} title={endpoint.path}>
        <span className={styles.endpointLabel}>
          <MethodBadge method={endpoint.method} />
          <span className={styles.endpointPath}>{endpoint.path}</span>
        </span>
      </th>
      {callers.map((caller) => {
        if (ownsEndpoint(caller, endpoint)) return <OwnCell key={actorKey(caller)} />;
        const on = isAllowed(allowed, endpoint, caller);
        return (
          <td key={actorKey(caller)} className={styles.cell}>
            <Checkbox className={styles.check}>
              <Checkbox.Input
                checked={on}
                onChange={() => onSet([endpoint.id], caller, !on)}
                aria-label={t("matrix.cellLabel", { caller: callerLabel(caller), method: endpoint.method, path: endpoint.path })}
              />
              <Checkbox.Indicator />
            </Checkbox>
          </td>
        );
      })}
    </tr>
  );
}

function OwnCell() {
  const t = useT("access");
  return (
    <td className={styles.cell} title={t("own.title")}>
      <span className={shared.own}>{t("own")}</span>
    </td>
  );
}
