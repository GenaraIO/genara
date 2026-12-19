"use client";

import { use, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { ArrowRight, ChevronDown } from "lucide-react";
import { Checkbox, ConfirmDialog } from "@/components/ui";
import { useProjectAddress, useVersionRestore } from "@/features/project";
import { ENTITY_TAGS } from "@/features/project-overview";
import { errorText, intlLocale, useT } from "@/i18n";
import { toast } from "@/store/toastStore";
import { formatAbsoluteDateTime } from "@/utils/dateTime/time-formater";
import { ROUTES } from "@/utils/routes";
import { actionVerb, entityIcon } from "../ui/historyPresentation";
import RangeDialog, { type TimeRange } from "../ui/RangeDialog";
import { HISTORY_FEED_LIMIT, useHistoryFeed, type ActorView } from "../useHistoryFeed";
import {
  collectRange,
  countAuthors,
  describeTransition,
  toLocalInput,
  type RangeChange,
  type RangeGroup,
} from "./compareRange";
import shared from "../shared.module.scss";
import styles from "./page.module.scss";

interface PageProps {
  params: Promise<{ projectSlug: string }>;
}

const WEEK_MS = 7 * 24 * 60 * 60 * 1000;

const formatPoint = (ms: number) =>
  Number.isNaN(ms)
    ? "—"
    : new Date(ms).toLocaleString(intlLocale(), { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

function ChangeRow({
  change,
  selected,
  onToggle,
  actorOf,
}: {
  change: RangeChange;
  selected: boolean;
  onToggle: () => void;
  actorOf: (actorId: string | null) => ActorView;
}) {
  const t = useT("history");
  const { before, after } = describeTransition(change);
  const rollbackable = change.restoreVersion !== null;
  const detail = [
    change.entries.length > 1 ? t("changes", { count: change.entries.length }) : null,
    change.laterCount > 0 ? t("compare.later", { count: change.laterCount }) : null,
    rollbackable ? null : t("compare.nothing"),
  ]
    .filter(Boolean)
    .join(" · ");

  return (
    <div className={styles.row}>
      <Checkbox className={styles.check}>
        <Checkbox.Input
          checked={selected}
          disabled={!rollbackable}
          onChange={onToggle}
          aria-label={t("compare.rollBackOne", { name: change.entityName })}
        />
        <Checkbox.Indicator />
      </Checkbox>
      <div className={styles.target}>
        <span className={styles.targetName}>{change.entityName}</span>
        {detail && <span className={styles.targetDetail}>{detail}</span>}
      </div>
      <div className={styles.transition}>
        <span className={before === "—" || before === t("notSet") ? styles.valueEmpty : styles.valueBefore}>
          {before}
        </span>
        <ArrowRight size={11} className={styles.arrow} aria-hidden />
        <span className={after === actionVerb("DELETED") ? styles.valueBefore : styles.valueAfter}>{after}</span>
      </div>
      <span className={styles.authors}>{change.actorIds.map((id) => actorOf(id).label).join(", ")}</span>
    </div>
  );
}

function GroupCard({
  group,
  selected,
  setSelected,
  actorOf,
}: {
  group: RangeGroup;
  selected: Set<string>;
  setSelected: (next: Set<string>) => void;
  actorOf: (actorId: string | null) => ActorView;
}) {
  const t = useT("history");
  const [open, setOpen] = useState(true);
  const Icon = entityIcon(group.entityType);
  const keys = group.changes.filter((change) => change.restoreVersion !== null).map((change) => change.key);
  const picked = keys.filter((key) => selected.has(key)).length;

  const toggleAll = () => {
    const next = new Set(selected);
    for (const key of keys) {
      if (picked === keys.length) next.delete(key);
      else next.add(key);
    }
    setSelected(next);
  };

  const toggle = (key: string) => {
    const next = new Set(selected);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setSelected(next);
  };

  return (
    <section className={styles.group}>
      <div className={`${styles.groupHead} ${open ? styles.groupHeadOpen : ""}`}>
        <Checkbox className={styles.check}>
          <Checkbox.Input
            checked={keys.length > 0 && picked === keys.length}
            indeterminate={picked > 0 && picked < keys.length}
            disabled={keys.length === 0}
            onChange={toggleAll}
            aria-label={t("compare.rollBackAllOf", { area: ENTITY_TAGS[group.entityType] ?? group.entityType })}
          />
          <Checkbox.Indicator />
        </Checkbox>
        <button type="button" className={styles.groupToggle} onClick={() => setOpen((v) => !v)} aria-expanded={open}>
          <Icon size={13} className={styles.groupIcon} aria-hidden />
          <span className={styles.groupName}>{ENTITY_TAGS[group.entityType] ?? group.entityType}</span>
          <span className={styles.groupCount}>{t("changes", { count: group.entryCount })}</span>
          <ChevronDown size={13} className={`${styles.chevron} ${open ? styles.chevronOpen : ""}`} aria-hidden />
        </button>
      </div>
      {open &&
        group.changes.map((change) => (
          <ChangeRow
            key={change.key}
            change={change}
            selected={selected.has(change.key)}
            onToggle={() => toggle(change.key)}
            actorOf={actorOf}
          />
        ))}
    </section>
  );
}

export default function HistoryComparePage({ params }: PageProps) {
  const { projectSlug } = use(params);
  const t = useT("history");
  const tCommon = useT("common");
  const { ref } = useProjectAddress(projectSlug);
  const { projectId, entries, isLoading, isError, isTruncated, actorOf } = useHistoryFeed();
  const restore = useVersionRestore(projectId);

  const [from, setFrom] = useState(() => toLocalInput(new Date(Date.now() - WEEK_MS)));
  const [to, setTo] = useState(() => toLocalInput(new Date()));
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<RangeChange[] | null>(null);
  const [isRollingBack, setIsRollingBack] = useState(false);
  const [isPickingRange, setIsPickingRange] = useState(false);

  // The timeline hands its range over in the URL; read after mount, the server render has none.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search);
    const fromParam = query.get("from");
    const toParam = query.get("to");
    if (fromParam) setFrom(fromParam);
    if (toParam) setTo(toParam);
  }, []);

  const fromMs = new Date(from).getTime();
  const toMs = new Date(to).getTime();
  const groups = useMemo(
    () => (Number.isNaN(fromMs) || Number.isNaN(toMs) ? [] : collectRange(entries, fromMs, toMs)),
    [entries, fromMs, toMs],
  );

  const all = groups.flatMap((group) => group.changes);
  const rollbackable = all.filter((change) => change.restoreVersion !== null);
  const chosen = rollbackable.filter((change) => selected.has(change.key));
  const changeCount = groups.reduce((sum, group) => sum + group.entryCount, 0);
  const oldestLoaded = entries[entries.length - 1];
  const missesOlder = isTruncated && oldestLoaded !== undefined && fromMs < new Date(oldestLoaded.createdAt).getTime();

  const applyRange = (range: TimeRange) => {
    setFrom(toLocalInput(new Date(range.from)));
    setTo(toLocalInput(new Date(range.to)));
    setIsPickingRange(false);
  };

  const startLabel = Number.isNaN(fromMs) ? "" : formatAbsoluteDateTime(new Date(fromMs).toISOString());
  const undoesLater = pending?.some((change) => change.laterCount > 0) ?? false;

  const rollBack = async () => {
    if (!pending) return;
    setIsRollingBack(true);
    let failed = 0;
    for (const change of pending) {
      try {
        await restore.mutateAsync({
          entityType: change.entityType,
          entityId: change.entityId,
          version: change.restoreVersion!,
        });
      } catch {
        failed += 1;
      }
    }
    setIsRollingBack(false);
    setPending(null);
    setSelected(new Set());
    const done = pending.length - failed;
    if (done > 0) {
      toast.success(t("compare.done", { items: t("items", { count: done }) }), {
        detail: t("compare.backTo", { date: startLabel }),
      });
    }
    if (failed > 0) toast.error(errorText("ERR_CLIENT_HISTORY_RESTORE_FAILED"));
  };

  return (
    <div className={`${shared.container} ${styles.page}`}>
      <div className={styles.top}>
        <nav className={shared.breadcrumb} aria-label={t("detail.breadcrumb")}>
          <Link href={ROUTES.projectHistory(ref)}>{t("page.title")}</Link>
          <span className={shared.breadcrumbSeparator}>/</span>
          <span className={shared.breadcrumbCurrent}>{t("compare.title")}</span>
        </nav>
        <h1 className={shared.title}>{t("compare.title")}</h1>
      </div>

      <div className={styles.range}>
        <button type="button" className={styles.point} onClick={() => setIsPickingRange(true)}>
          <span className={styles.pointLabel}>{t("range.from")}</span>
          <span className={styles.pointValue}>{formatPoint(fromMs)}</span>
        </button>
        <ArrowRight size={14} className={styles.arrow} aria-hidden />
        <button type="button" className={`${styles.point} ${styles.pointActive}`} onClick={() => setIsPickingRange(true)}>
          <span className={styles.pointLabel}>{t("range.to")}</span>
          <span className={styles.pointValue}>{formatPoint(toMs)}</span>
        </button>
        <span className={styles.summary}>
          {t("page.rangeSummary", {
            changes: t("changes", { count: changeCount }),
            areas: t("areas", { count: groups.length }),
            authors: t("authors", { count: countAuthors(groups) }),
          })}
        </span>
      </div>

      {missesOlder && oldestLoaded && (
        <p className={shared.note}>
          {t("compare.truncated", {
            limit: HISTORY_FEED_LIMIT,
            date: formatAbsoluteDateTime(oldestLoaded.createdAt),
          })}
        </p>
      )}

      {isLoading && <p className={shared.state}>{tCommon("loading")}</p>}
      {isError && <p className={shared.stateError}>{errorText("ERR_CLIENT_HISTORY_LOAD_FAILED")}</p>}
      {!isLoading && !isError && groups.length === 0 && (
        <p className={shared.state}>{t("compare.empty")}</p>
      )}

      <div className={styles.groups}>
        {groups.map((group) => (
          <GroupCard
            key={group.entityType}
            group={group}
            selected={selected}
            setSelected={setSelected}
            actorOf={actorOf}
          />
        ))}
      </div>

      {rollbackable.length > 0 && (
        <div className={styles.actionBar}>
          <div className={styles.actionText}>
            <span className={styles.actionCount}>{t("compare.selected", { items: t("items", { count: chosen.length }) })}</span>
            <span className={styles.actionHint}>{t("compare.hint")}</span>
          </div>
          <div className={styles.actionButtons}>
            <button
              type="button"
              className={shared.primaryButton}
              disabled={chosen.length === 0 || isRollingBack}
              onClick={() => setPending(chosen)}>
              {t("compare.rollBackSelection")}
            </button>
            <button
              type="button"
              className={shared.secondaryButton}
              disabled={isRollingBack}
              onClick={() => setPending(rollbackable)}>
              {t("compare.rollBackAll", { count: rollbackable.length })}
            </button>
          </div>
        </div>
      )}

      {isPickingRange && (
        <RangeDialog
          initial={{ from: fromMs, to: toMs }}
          onApply={applyRange}
          onClose={() => setIsPickingRange(false)}
        />
      )}

      {pending && (
        <ConfirmDialog
          title={t("compare.confirmTitle", { items: t("items", { count: pending.length }) })}
          message={t(undoesLater ? "compare.confirmLater" : "compare.confirmMessage", { date: startLabel })}
          confirmLabel={isRollingBack ? t("compare.rollingBack") : t("compare.rollBack")}
          tone="neutral"
          isBusy={isRollingBack}
          onCancel={() => setPending(null)}
          onConfirm={rollBack}
        />
      )}
    </div>
  );
}
