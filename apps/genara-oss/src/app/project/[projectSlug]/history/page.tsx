"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { X } from "lucide-react";
import { Select, Skeleton, Textbox, type SelectOption } from "@/components/ui";
import { HistoryFeedSkeleton, useProjectAddress } from "@/features/project";
import type { ActivityFeedEntry } from "@/features/project";
import { ENTITY_TAGS } from "@/features/project-overview";
import { errorText, intlLocale, useT } from "@/i18n";
import { ROUTES } from "@/utils/routes";
import { dayKey, formatDayLabel } from "@/utils/dateTime/time-formater";
import RangeDialog, { type TimeRange } from "./ui/RangeDialog";
import TimelineRow from "./ui/TimelineRow";
import { useEntityLinks } from "./useEntityLinks";
import { capitalize } from "./ui/changePresentation";
import { toLocalInput } from "./compare/compareRange";
import { HISTORY_FEED_LIMIT, useHistoryFeed } from "./useHistoryFeed";
import shared from "./shared.module.scss";
import styles from "./page.module.scss";

interface PageProps {
  params: Promise<{ projectSlug: string }>;
}

const PARAM = { area: "area", actor: "actor", period: "period", from: "from", to: "to" } as const;
const ANY_TIME = "all";
const CUSTOM = "custom";
const DAY_MS = 24 * 60 * 60 * 1000;

const PRESET_DAYS: Record<string, number> = { "24h": 1, "7d": 7, "30d": 30 };

type DayGroup = { key: string; label: string; date: string; entries: ActivityFeedEntry[] };

function groupByDay(entries: ActivityFeedEntry[]): DayGroup[] {
  const groups = new Map<string, DayGroup>();
  for (const entry of entries) {
    const key = dayKey(entry.createdAt);
    const group = groups.get(key);
    if (group) {
      group.entries.push(entry);
      continue;
    }
    const { label, date } = formatDayLabel(entry.createdAt);
    groups.set(key, { key, label: capitalize(label.toLowerCase()), date, entries: [entry] });
  }
  return [...groups.values()];
}

function formatRangePoint(ms: number): string {
  return new Date(ms).toLocaleString(intlLocale(), {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

// replaceState, not router.replace: a filter change is no navigation and must not refetch the page.
function writeParams(updates: Partial<Record<(typeof PARAM)[keyof typeof PARAM], string[]>>) {
  const url = new URL(window.location.href);
  for (const [name, values] of Object.entries(updates)) {
    url.searchParams.delete(name);
    for (const value of values ?? []) url.searchParams.append(name, value);
  }
  window.history.replaceState(window.history.state, "", url);
}

function readCustomRange(query: URLSearchParams): TimeRange | null {
  const from = new Date(query.get(PARAM.from) ?? "").getTime();
  const to = new Date(query.get(PARAM.to) ?? "").getTime();
  return Number.isNaN(from) || Number.isNaN(to) || from > to ? null : { from, to };
}

function rangeOf(period: string, custom: TimeRange | null, now: number): TimeRange | null {
  if (period === CUSTOM) return custom;
  const days = PRESET_DAYS[period];
  return days === undefined ? null : { from: now - days * DAY_MS, to: now };
}

export default function HistoryPage({ params }: PageProps) {
  const { projectSlug } = use(params);
  const t = useT("history");
  const tCommon = useT("common");
  const { ref } = useProjectAddress(projectSlug);
  const {
    projectId,
    projectName,
    entries,
    actorIds,
    isLoading,
    isError,
    isTruncated,
    actorOf,
    resolveTypeName,
  } = useHistoryFeed();
  const { hrefOf, serviceIdOf } = useEntityLinks(projectId, ref, entries);

  const [areas, setAreas] = useState<string[]>([]);
  const [actors, setActors] = useState<string[]>([]);
  const [period, setPeriod] = useState(ANY_TIME);
  const [custom, setCustom] = useState<TimeRange | null>(null);
  const [isPickingRange, setIsPickingRange] = useState(false);
  const [search, setSearch] = useState("");

  // Read after mount: the server render has no URL to agree with.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    setAreas(query.getAll(PARAM.area));
    setActors(query.getAll(PARAM.actor));
    const periodParam = query.get(PARAM.period);
    if (periodParam && periodParam in PRESET_DAYS) setPeriod(periodParam);
    const customRange = periodParam === CUSTOM ? readCustomRange(query) : null;
    if (customRange) {
      setCustom(customRange);
      setPeriod(CUSTOM);
    }
  }, []);

  const pickAreas = (next: string[]) => {
    writeParams({ [PARAM.area]: next });
    setAreas(next);
  };

  const pickActors = (next: string[]) => {
    writeParams({ [PARAM.actor]: next });
    setActors(next);
  };

  const pickPeriod = (value: string) => {
    if (value === CUSTOM) {
      setIsPickingRange(true);
      return;
    }
    writeParams({
      [PARAM.period]: value === ANY_TIME ? [] : [value],
      [PARAM.from]: [],
      [PARAM.to]: [],
    });
    setPeriod(value);
  };

  const applyRange = (range: TimeRange) => {
    writeParams({
      [PARAM.period]: [CUSTOM],
      [PARAM.from]: [toLocalInput(new Date(range.from))],
      [PARAM.to]: [toLocalInput(new Date(range.to))],
    });
    setCustom(range);
    setPeriod(CUSTOM);
    setIsPickingRange(false);
  };

  const hasActiveFilters =
    areas.length > 0 || actors.length > 0 || period !== ANY_TIME || search.trim() !== "";

  const clearFilters = () => {
    writeParams({
      [PARAM.area]: [],
      [PARAM.actor]: [],
      [PARAM.period]: [],
      [PARAM.from]: [],
      [PARAM.to]: [],
    });
    setAreas([]);
    setActors([]);
    setPeriod(ANY_TIME);
    setCustom(null);
    setSearch("");
  };

  const areaOptions = useMemo<SelectOption[]>(
    () =>
      [...new Set(entries.map((entry) => entry.entityType))].map((type) => ({
        value: type,
        label: ENTITY_TAGS[type] ?? type,
      })),
    [entries],
  );

  const actorOptions = useMemo<SelectOption[]>(
    () =>
      [...new Set([...actorIds, ...actors])].map((id) => ({
        value: id,
        label: actorOf(id).isSelf ? t("page.you") : actorOf(id).label,
      })),
    [actorIds, actors, actorOf, t],
  );

  const customLabel =
    period === CUSTOM && custom
      ? `${formatRangePoint(custom.from)} – ${formatRangePoint(custom.to)}`
      : t("page.custom");
  const periodOptions: SelectOption[] = [
    { value: ANY_TIME, label: t("page.anyTime") },
    { value: "24h", label: t("page.last24h") },
    { value: "7d", label: t("page.last7d") },
    { value: "30d", label: t("page.last30d") },
    { value: CUSTOM, label: customLabel },
  ];

  const range = useMemo(() => rangeOf(period, custom, Date.now()), [period, custom]);

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    return entries.filter((entry) => {
      if (areas.length > 0 && !areas.includes(entry.entityType)) return false;
      if (actors.length > 0 && !actors.includes(entry.actorId ?? "")) return false;
      const at = new Date(entry.createdAt).getTime();
      if (range && (at < range.from || at > range.to)) return false;
      if (!query) return true;
      return [entry.entityName, entry.description ?? "", actorOf(entry.actorId).label].some(
        (text) => text.toLowerCase().includes(query),
      );
    });
  }, [entries, areas, actors, range, search, actorOf]);

  const groups = useMemo(() => groupByDay(filtered), [filtered]);

  const rollBackHref = range
    ? `${ROUTES.projectHistoryCompare(ref)}?${new URLSearchParams({
        from: toLocalInput(new Date(range.from)),
        to: toLocalInput(new Date(range.to)),
      })}`
    : null;
  const authorCount = new Set(filtered.map((entry) => entry.actorId)).size;
  const areaCount = new Set(filtered.map((entry) => entry.entityType)).size;

  return (
    <div className={shared.container}>
      <header className={shared.header}>
        <div className={shared.heading}>
          <h1 className={shared.title}>{t("page.title")}</h1>
          <p className={shared.subtitle}>
            {projectName ? `${projectName} · ` : ""}
            {t("page.subtitle", { changes: t("changes", { count: entries.length }) })}
          </p>
        </div>
      </header>

      <div className={styles.toolbar}>
        <div className={styles.filters}>
          <Select.Input
            ariaLabel={t("page.filterArea")}
            prefix={t("page.filterArea")}
            placeholder={tCommon("filterAll")}
            className={styles.filter}
            values={areas}
            onValuesChange={pickAreas}
            options={areaOptions}
          />
          <Select.Input
            ariaLabel={t("page.filterPerson")}
            prefix={t("page.filterPerson")}
            placeholder={tCommon("filterAll")}
            className={styles.filter}
            values={actors}
            onValuesChange={pickActors}
            options={actorOptions}
          />
          <Select.Input
            ariaLabel={t("page.filterPeriod")}
            prefix={t("page.filterPeriod")}
            className={styles.filter}
            value={period}
            onValueChange={pickPeriod}
            options={periodOptions}
          />
          {hasActiveFilters && (
            <button type="button" className={styles.clearButton} onClick={clearFilters}>
              <X size={13} aria-hidden />
              {tCommon("clearFilters")}
              {entries.length > filtered.length && (
                <span className={styles.hiddenCount}>
                  {tCommon("hidden", { count: entries.length - filtered.length })}
                </span>
              )}
            </button>
          )}
        </div>
        <Textbox.SearchField
          className={styles.search}
          placeholder={t("page.search")}
          aria-label={t("page.search")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
      </div>

      {rollBackHref && (
        <div className={styles.rangeBar}>
          <span className={styles.rangeSummary}>
            {t("page.rangeSummary", {
              changes: t("changes", { count: filtered.length }),
              areas: t("areas", { count: areaCount }),
              authors: t("authors", { count: authorCount }),
            })}
          </span>
          <Link href={rollBackHref} className={shared.secondaryButton}>
            {t("page.rollBack")}
          </Link>
        </div>
      )}

      {isLoading && (
        <Skeleton label={tCommon("loading")}>
          <HistoryFeedSkeleton />
        </Skeleton>
      )}
      {isError && (
        <p className={shared.stateError}>{errorText("ERR_CLIENT_HISTORY_LOAD_FAILED")}</p>
      )}
      {!isLoading && !isError && filtered.length === 0 && (
        <p className={shared.state}>
          {hasActiveFilters ? t("page.noMatch") : t("page.none")}
          {hasActiveFilters && (
            <button type="button" className={styles.clearLink} onClick={clearFilters}>
              {tCommon("clearFilters")}
            </button>
          )}
        </p>
      )}

      <div className={styles.feed}>
        {groups.map((group) => (
          <section key={group.key} className={styles.group}>
            <div className={styles.groupHeader}>
              <span className={styles.groupLabel}>{group.label}</span>
              <span className={styles.groupDate}>{group.date}</span>
              <span className={styles.groupRule} />
              <span className={styles.groupCount}>
                {t("changes", { count: group.entries.length })}
              </span>
            </div>
            <div className={styles.rows}>
              {group.entries.map((entry) => (
                <TimelineRow
                  key={entry.id}
                  entry={entry}
                  history={entries}
                  projectId={projectId}
                  href={ROUTES.projectHistoryChange(ref, entry.id)}
                  openHref={hrefOf(entry)}
                  serviceId={
                    entry.entityType === "ENDPOINT" ? serviceIdOf(entry.entityId) : undefined
                  }
                  actor={actorOf(entry.actorId)}
                  resolveTypeName={resolveTypeName}
                />
              ))}
            </div>
          </section>
        ))}
      </div>

      {isTruncated && (
        <p className={shared.note}>{t("page.truncated", { limit: HISTORY_FEED_LIMIT })}</p>
      )}

      {isPickingRange && (
        <RangeDialog
          initial={custom ?? { from: Date.now() - 7 * DAY_MS, to: Date.now() }}
          onApply={applyRange}
          onClose={() => setIsPickingRange(false)}
        />
      )}
    </div>
  );
}
