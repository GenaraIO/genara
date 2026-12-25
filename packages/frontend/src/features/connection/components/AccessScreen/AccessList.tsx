"use client";

import EditButton from "@/features/graph/components/EditButton";
import { targetOf } from "@/features/graph/target";
import { useMemo, useState } from "react";
import { ChevronRight } from "lucide-react";
import { Checkbox } from "@/components/ui";
import { refKey } from "@genara-io/model";
import { NewElementMenu, type NewElement } from "@/features/element";
import { useT } from "@/i18n";
import type { ElementTypeName } from "@core/schemas/flow";
import { buildAccess, keyFor, levelOf, partnersOf, type AccessFilter, type AccessGroup, type AccessRow, type AccessState, type By, type Level, type Selection } from "../../graph/access";
import { workloadLookup, type End, type Graph } from "@/features/graph/model";
import { EndMark, EndName, kindClass, KindMark } from "@/features/graph/components/KindMark";
import { showWhole } from "./showWhole";
import styles from "./AccessScreen.module.scss";

const TYPES: ElementTypeName[] = ["endpoint", "function", "event", "database", "externalTool", "actor", "cronJob"];
const LEVELS = ["", "read", "readwrite"] as const;
/** Beyond this many rows, only the groups with something allowed stand open. */
const OPEN_ALL_ROWS = 150;

type Props = {
  projectId: string;
  graph: Graph;
  state: AccessState;
  by: By;
  selection: Selection;
  filter: AccessFilter;
  onFilterChange: (filter: AccessFilter) => void;
  /** Just created: scrolled into view. */
  created?: string;
  onChange: (changes: Record<string, Level>) => void;
  onCreated: (key: string) => void;
};

/** Everything the choice could be connected with. An element is ticked row by row; a service shows the sum of its elements. */
export default function AccessList({ projectId, graph, state, by, selection, filter, created, onFilterChange, onChange, onCreated }: Props) {
  const t = useT("connection");
  const [folded, setFolded] = useState<Readonly<Record<string, boolean>>>({});
  const [openRow, setOpenRow] = useState<string | null>(null);
  const { groups, allowed, total, types } = useMemo(() => buildAccess(graph, state, by, selection, filter), [graph, state, by, selection, filter]);
  const ownWorkload = selection.service?.workloadId ?? (selection.end ? workloadLookup(graph)(selection.end) : undefined);
  const type = selection.end?.type;
  const verb = by === "receiver" ? (type === "event" ? "access.sentBy" : "access.usedBy") : type === "event" || type === "cronJob" ? "access.starts" : "access.may";
  const name = selection.service?.name ?? selection.end!.label;
  const allOpen = groups.reduce((sum, group) => sum + group.rows.length, 0) <= OPEN_ALL_ROWS;
  const empty = filter.query.trim() ? t("access.noMatch", { query: filter.query.trim() }) : filter.onlyUnflowed ? t("access.allInFlows") : filter.onlyAllowed ? t("access.noneAllowed") : t("access.noneOfKind");

  // It was created to be connected: an element gets it as an unsaved change, a service first asks which of its elements.
  const connectCreated = (element: NewElement) => {
    const key = refKey(element);
    const { end } = selection;
    if (end) onChange({ [keyFor(by, end, { key })]: element.type === "database" || end.type === "database" ? "read" : "on" });
    else setOpenRow(key);
    setFolded({ ...folded, [element.serviceId ?? element.type]: false });
    onCreated(key);
  };
  const partners = partnersOf(by, selection);

  const workloadHint = (group: AccessGroup): string => {
    const workload = graph.workloads.find((entry) => entry.id === group.service?.workloadId);
    if (!workload || workload.services.length < 2) return "";
    return t(workload.id === ownWorkload ? "access.sameProcess" : "access.inWorkload", { name: workload.name });
  };

  return (
    <div className={styles.list}>
      <header className={styles.listHead}>
        <div className={styles.choice}>
          {selection.service ? <KindMark type="service" size={16} /> : <EndMark end={selection.end!} size={16} />}
          <h2 title={name}>{selection.end ? <EndName end={selection.end} /> : name}</h2>
          <span>{t(verb)}</span>
          <span className={styles.sum}>{t("access.sum", { count: allowed, total })}</span>
          <EditButton target={selection.end ? targetOf(selection.end) : { type: "service", id: selection.service!.id }} name={name} labelled />
        </div>
        <div className={styles.filters}>
          <input
            type="search"
            className={styles.search}
            value={filter.query}
            onChange={(event) => onFilterChange({ ...filter, query: event.target.value })}
            placeholder={t("access.search")}
            aria-label={t("access.searchLabel")}
          />
          <div className={styles.chips} role="group" aria-label={t("access.kinds")}>
            {(["all", ...TYPES.filter((entry) => types.has(entry))] as const).map((entry) => (
              <button key={entry} type="button" className={filter.type === entry ? styles.chipActive : undefined} aria-pressed={filter.type === entry} onClick={() => onFilterChange({ ...filter, type: entry })}>
                {t(`access.kind.${entry}`)}
                <span className={styles.count}>{entry === "all" ? total : types.get(entry)}</span>
              </button>
            ))}
          </div>
          <div className={`${styles.chips} ${styles.only}`}>
            <button type="button" className={filter.onlyAllowed ? styles.chipActive : undefined} aria-pressed={filter.onlyAllowed} onClick={() => onFilterChange({ ...filter, onlyAllowed: !filter.onlyAllowed })}>
              {t("access.onlyAllowed")}
            </button>
          </div>
          <NewElementMenu projectId={projectId} label={t("create.allow")} hint={t("create.allowHint", { name })} types={TYPES.filter((entry) => partners.includes(entry))} onCreated={connectCreated} />
        </div>
      </header>
      <div className={styles.listScroll}>
        {groups.length === 0 && <p className={styles.nothing}>{empty}</p>}
        {groups.map((group) => {
          const title = group.service?.name ?? t(`access.kind.${group.type!}`);
          const open = folded[group.id] === undefined ? allOpen || group.allowed > 0 || filter.query.trim() !== "" : !folded[group.id];
          return (
            <section key={group.id}>
              <GroupHead
                group={group}
                title={title}
                hint={workloadHint(group)}
                open={open}
                onFold={() => setFolded({ ...folded, [group.id]: open })}
                // Many at once only for the endpoints and functions of a service, and only what is listed right now.
                onAll={
                  selection.end && selection.end.type !== "database" && group.service
                    ? (level) => onChange(Object.fromEntries(group.rows.map((row) => [keyFor(by, selection.end!, row.other), level])))
                    : undefined
                }
              />
              {open &&
                group.rows.map((row) => (
                  <Row
                    key={row.other.key}
                    row={row}
                    by={by}
                    state={state}
                    selection={selection}
                    name={name}
                    open={openRow === row.other.key}
                    created={created === row.other.key}
                    onOpen={() => setOpenRow(openRow === row.other.key ? null : row.other.key)}
                    onChange={(own, level) => onChange({ [keyFor(by, own, row.other)]: level })}
                  />
                ))}
            </section>
          );
        })}
      </div>
    </div>
  );
}

type GroupHeadProps = { group: AccessGroup; title: string; hint: string; open: boolean; onFold: () => void; onAll?: (level: Level) => void };

function GroupHead({ group, title, hint, open, onFold, onAll }: GroupHeadProps) {
  const t = useT("connection");
  const ticked = group.rows.filter((row) => row.allowed.length > 0).length;
  const all = ticked === group.rows.length;
  const label = t(all ? "access.removeAll" : "access.allowAll", { name: title });
  return (
    <div className={styles.groupHead}>
      <button type="button" className={styles.fold} aria-expanded={open} aria-label={t(open ? "fold.close" : "fold.open", { name: title })} onClick={onFold}>
        <ChevronRight size={12} />
      </button>
      {onAll && (
        <Checkbox>
          <Checkbox.Input checked={all} indeterminate={ticked > 0 && !all} onChange={() => onAll(all ? "" : "on")} aria-label={label} title={label} />
          <Checkbox.Indicator />
        </Checkbox>
      )}
      <KindMark type={group.service ? "service" : group.type!} />
      <strong>{title}</strong>
      {hint && <span className={styles.hint}>{hint}</span>}
      <span className={styles.sum}>{t("access.sum", { count: group.allowed, total: group.total })}</span>
    </div>
  );
}

type RowProps = {
  row: AccessRow;
  by: By;
  state: AccessState;
  selection: Selection;
  name: string;
  open: boolean;
  created: boolean;
  onOpen: () => void;
  onChange: (own: End, level: Level) => void;
};

function Row({ row, by, state, selection, name, open, created, onOpen, onChange }: RowProps) {
  const t = useT("connection");
  const { other } = row;
  const isDatabase = other.type === "database" || selection.end?.type === "database";
  const on = row.allowed.length > 0;
  const label = t("access.pair", { a: name, b: other.label });
  const names = selection.service && on ? t(by === "caller" ? "access.by" : "access.on", { names: row.allowed.map((end) => end.label).join(", ") }) : "";
  const flow = !on ? "" : row.unflowed ? t("list.unflowed") : row.fresh ? t("access.unsaved") : row.flows.length > 1 ? `${row.flows[0]} +${row.flows.length - 1}` : (row.flows[0] ?? "");
  const kind = isDatabase && selection.service && row.level !== "" && row.level !== "on" ? t(`level.${row.level}`) : t(`link.${row.kind}`);

  return (
    <div ref={created ? showWhole : undefined} className={`${styles.row} ${open ? styles.rowOpen : ""} ${on ? "" : styles.rowOff}`}>
      <div className={styles.rowLine}>
        {selection.end && !isDatabase ? (
          <Checkbox className={styles.rowTick}>
            <Checkbox.Input checked={on} onChange={() => onChange(selection.end!, on ? "" : "on")} aria-label={label} />
            <Checkbox.Indicator />
            <RowName row={row} names={names} />
          </Checkbox>
        ) : (
          <div className={styles.rowTick}>
            <span className={`${styles.dot} ${on ? styles.dotOn : ""}`} aria-hidden />
            <RowName row={row} names={names} />
          </div>
        )}
        <span className={row.unflowed && on ? styles.warning : styles.hint} title={row.flows.join(", ")}>
          {flow}
        </span>
        <span className={`${styles.kind} ${kindClass(row.kind)}`}>{kind}</span>
        {selection.end && isDatabase && (
          <span className={styles.levels} role="group" aria-label={label}>
            {LEVELS.map((level) => (
              <button key={level} type="button" className={row.level === level ? styles.levelActive : undefined} aria-pressed={row.level === level} onClick={() => onChange(selection.end!, level)}>
                {t(level === "" ? "level.none" : `level.${level}`)}
              </button>
            ))}
          </span>
        )}
        {selection.service && (
          <button type="button" className={styles.more} aria-expanded={open} aria-label={`${t(open ? "access.done" : on ? "access.change" : "access.allow")}: ${label}`} onClick={onOpen}>
            {t(open ? "access.done" : on ? "access.change" : "access.allow")}
          </button>
        )}
        <span className={`${styles.changed} ${row.changed ? styles.changedOn : ""}`} title={row.changed ? t("access.unsavedHint") : undefined} />
      </div>
      {open && selection.service && (
        <div className={styles.elements} ref={showWhole}>
          <p>{by === "caller" ? t("access.askCaller", { service: name }) : t("access.askReceiver", { service: name, name: other.label })}</p>
          <div>
            {row.possible.map((own) => {
              const level = levelOf(state, keyFor(by, own, other));
              const next: Level = isDatabase ? (level === "" ? "read" : level === "read" ? "readwrite" : "") : level === "" ? "on" : "";
              return (
                <button key={own.key} type="button" className={level !== "" ? styles.elementOn : undefined} aria-pressed={level !== ""} onClick={() => onChange(own, next)}>
                  <EndMark end={own} size={12} />
                  <EndName end={own} />
                  {isDatabase && level !== "" && <span className={styles.count}>{t(level === "readwrite" ? "level.readwrite" : "level.read")}</span>}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

function RowName({ row: { other }, names }: { row: AccessRow; names: string }) {
  return (
    <>
      <span className={styles.rowMark}>
        <EndMark end={other} />
      </span>
      <EndName end={other} />
      {names && (
        <span className={styles.via} title={names}>
          {names}
        </span>
      )}
    </>
  );
}
