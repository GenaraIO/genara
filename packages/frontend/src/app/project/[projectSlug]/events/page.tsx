"use client";

import { useConnections } from "@/features/graph/hooks";
import { useMemo, useState } from "react";
import { Plus, Zap, MoreHorizontal, Pencil, Trash2 } from "lucide-react";
import styles from "./page.module.scss";
import { useEvents, DeleteEventDialog, EventModal } from "@/features/event";
import { useDataTypes } from "@/features/data-type";
import { useProjectId } from "@/features/project";
import { PageHeader } from "@/components/layout";
import { ContextMenu, Select, Textbox } from "@/components/ui";
import { errorText, useT, type MessageKey } from "@/i18n";
import { LIST_SORTS, isListSort, sortList, type ListSort } from "@/utils/listSort";
import type { EventResponse } from "@/features/event";

const ALL_PAYLOADS = "all";

type UsageFilter = "all" | "used" | "unused";

const USAGE_FILTERS: { value: UsageFilter; label: MessageKey<"pages"> }[] = [
  { value: "all", label: "events.all" },
  { value: "used", label: "events.used" },
  { value: "unused", label: "events.unused" },
];

const isUsageFilter = (value: string): value is UsageFilter =>
  USAGE_FILTERS.some((filter) => filter.value === value);

export default function EventsPage() {
  const t = useT("pages");
  const tCommon = useT("common");
  const projectId = useProjectId();
  const { data: events = [], isLoading, isError } = useEvents(projectId);
  const { data: dataTypes = [] } = useDataTypes(projectId);
  const { data: connections = [] } = useConnections(projectId);

  const [isCreateModalOpen, setIsCreateModalOpen] = useState(false);
  const [editingEvent, setEditingEvent] = useState<EventResponse | null>(null);
  const [deletingEvent, setDeletingEvent] = useState<EventResponse | null>(null);
  const [search, setSearch] = useState("");
  const [payloadFilter, setPayloadFilter] = useState(ALL_PAYLOADS);
  const [usageFilter, setUsageFilter] = useState<UsageFilter>("all");
  const [sort, setSort] = useState<ListSort>("name");


  const dataTypeName = (id: string) => dataTypes.find((dt) => dt.id === id)?.name ?? id;

  const payloadOptions = useMemo(() => {
    const usedIds = new Set(events.map((event) => event.payloadDataTypeId));
    return dataTypes
      .filter((dataType) => usedIds.has(dataType.id))
      .map((dataType) => ({ value: dataType.id, label: dataType.name }));
  }, [events, dataTypes]);

  // Used: something sends it or it starts something, by a connection.
  const connectedEventIds = useMemo(
    () => new Set(connections.flatMap((connection) => [connection.from, connection.to].filter((end) => end.type === "event").map((end) => end.id))),
    [connections],
  );

  const filtered = useMemo(() => {
    const query = search.trim().toLowerCase();
    const payloadName = (id: string) => dataTypes.find((dt) => dt.id === id)?.name ?? "";
    const matchesSearch = (event: EventResponse) =>
      !query ||
      [event.name, event.description ?? "", payloadName(event.payloadDataTypeId)].some((text) =>
        text.toLowerCase().includes(query),
      );
    const matchesUsage = (event: EventResponse) =>
      usageFilter === "all" || (usageFilter === "used") === connectedEventIds.has(event.id);
    const matchesPayload = (event: EventResponse) =>
      payloadFilter === ALL_PAYLOADS || event.payloadDataTypeId === payloadFilter;
    return sortList(
      events.filter((event) => matchesPayload(event) && matchesUsage(event) && matchesSearch(event)),
      sort,
    );
  }, [events, dataTypes, connectedEventIds, search, payloadFilter, usageFilter, sort]);


  return (
    <div className={styles.container}>
      {isCreateModalOpen && (
        <EventModal
          projectId={projectId}
          onClose={() => setIsCreateModalOpen(false)}
        />
      )}
      {editingEvent && (
        <EventModal projectId={projectId} event={editingEvent} onClose={() => setEditingEvent(null)} />
      )}
      {deletingEvent && (
        <DeleteEventDialog projectId={projectId} event={deletingEvent} onClose={() => setDeletingEvent(null)} />
      )}

      <PageHeader
        title={t("events.title")}
        subtitle={t("events.subtitle")}
        actions={
          <button onClick={() => setIsCreateModalOpen(true)} className="cta-button medium-button">
            <Plus size={16} />
            {t("events.create")}
          </button>
        }
      />

      <div className={styles.filtersSection}>
        <Textbox.SearchField
          className={styles.searchWrapper}
          placeholder={t("events.search")}
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <Select.Input
          ariaLabel={t("events.payloadLabel")}
          className={styles.payloadFilter}
          value={payloadFilter}
          onValueChange={setPayloadFilter}
          options={[{ value: ALL_PAYLOADS, label: t("events.allPayloads") }, ...payloadOptions]}>
          <Select.Search placeholder={t("events.searchTypes")} />
          <Select.Options emptyText={tCommon("noMatches")} />
        </Select.Input>
        <Select.Input
          ariaLabel={t("events.usageLabel")}
          className={styles.payloadFilter}
          value={usageFilter}
          onValueChange={(value) => {
            if (isUsageFilter(value)) setUsageFilter(value);
          }}
          options={USAGE_FILTERS.map((filter) => ({ ...filter, label: t(filter.label) }))}
        />
        <Select.Input
          ariaLabel={t("events.sortLabel")}
          className={styles.sortSelect}
          value={sort}
          onValueChange={(value) => {
            if (isListSort(value)) setSort(value);
          }}
          options={LIST_SORTS}
        />
      </div>

      {isLoading && <p className={styles.stateText}>{tCommon("loading")}</p>}
      {isError && <p className={styles.errorText}>{errorText("ERR_EVENT_NOT_FOUND")}</p>}
      {!isLoading && events.length === 0 && <p className={styles.stateText}>{t("events.empty")}</p>}
      {events.length > 0 && filtered.length === 0 && (
        <p className={styles.stateText}>{t("events.noMatch")}</p>
      )}

      {filtered.length > 0 && (
        <div className={styles.eventList}>
          {filtered.map((event) => (
            <div key={event.id} className={styles.eventRow} onClick={() => setEditingEvent(event)}>
              <div className={styles.rowInfo}>
                <div className={styles.rowTitleLine}>
                  <span className={styles.rowName}>{event.name}</span>
                  <code className={styles.payloadBadge}>
                    <Zap size={12} /> {dataTypeName(event.payloadDataTypeId)}
                  </code>
                </div>
                {event.description && <p className={styles.rowDescription}>{event.description}</p>}
              </div>

              <div className={styles.rowActions} onClick={(e) => e.stopPropagation()}>
                <ContextMenu>
                  <ContextMenu.Trigger trigger="click" align="end">
                    <button className={styles.menuButton} aria-label={tCommon("options")}>
                      <MoreHorizontal size={16} />
                    </button>
                  </ContextMenu.Trigger>
                  <ContextMenu.Content>
                    <ContextMenu.Item icon={<Pencil size={14} />} onClick={() => setEditingEvent(event)}>
                      {tCommon("action.edit")}
                    </ContextMenu.Item>
                    <ContextMenu.Separator />
                    <ContextMenu.DestructiveItem
                      icon={<Trash2 size={14} />}
                      onClick={() => setDeletingEvent(event)}>
                      {t("events.delete")}
                    </ContextMenu.DestructiveItem>
                  </ContextMenu.Content>
                </ContextMenu>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
