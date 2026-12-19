"use client";

import { useState } from "react";
import { MoreHorizontal, Pencil, Trash2, X } from "lucide-react";
import { ContextMenu, Select, Tabs, Textbox } from "@/components/ui";
import { useT } from "@/i18n";
import { ENUM_KINDS, type EnumKind, type EnumResponse } from "@core/schemas/enum";
import { formatTimeAgo } from "@/utils/dateTime/time-formater";
import type { EnumUse } from "../../model";
import EnumChips from "../EnumChips/EnumChips";
import styles from "./EnumTable.module.scss";

type Usage = "all" | "used" | "unused";

const USAGES: Usage[] = ["all", "used", "unused"];

type Props = {
  enums: EnumResponse[];
  uses: Map<string, EnumUse[]>;
  /** The enum created just now, marked until the page is left. */
  newId: string | null;
  onOpen: (id: string) => void;
  onDelete: (definition: EnumResponse) => void;
};

const matchesQuery = (definition: EnumResponse, needle: string) =>
  [
    definition.name,
    definition.description ?? "",
    ...definition.members.flatMap((member) => [String(member.value), member.name]),
  ].some((text) => text.toLowerCase().includes(needle));

const countUses = (uses: Map<string, EnumUse[]>, definition: EnumResponse) =>
  uses.get(definition.id)?.length ?? 0;

const matchesUsage = (count: number, usage: Usage) =>
  usage === "all" || (usage === "used" ? count > 0 : count === 0);

/** Every enum as one row: values, kind, where it is used and when it changed; a click opens the editor. */
export default function EnumTable({ enums, uses, newId, onOpen, onDelete }: Props) {
  const t = useT("enum");
  const tCommon = useT("common");
  const [query, setQuery] = useState("");
  const [usage, setUsage] = useState<Usage>("all");
  const [kinds, setKinds] = useState<EnumKind[]>([]);

  const needle = query.trim().toLowerCase();
  const visible = [...enums]
    .sort((a, b) => a.name.localeCompare(b.name))
    .filter((definition) => {
      if (!matchesUsage(countUses(uses, definition), usage)) return false;
      if (kinds.length > 0 && !kinds.includes(definition.kind)) return false;
      return !needle || matchesQuery(definition, needle);
    });
  const usageCounts = Object.fromEntries(
    USAGES.map((each) => [
      each,
      enums.filter((definition) => matchesUsage(countUses(uses, definition), each)).length,
    ]),
  ) as Record<Usage, number>;
  const hasFilters = needle.length > 0 || usage !== "all" || kinds.length > 0;
  const hidden = enums.length - visible.length;

  const clearFilters = () => {
    setQuery("");
    setUsage("all");
    setKinds([]);
  };

  return (
    <div className={styles.wrap}>
      <div className={styles.filters}>
        <Textbox.SearchField
          className={styles.search}
          aria-label={t("list.search")}
          placeholder={t("list.search")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />

        <Tabs
          className={styles.usage}
          value={usage}
          onValueChange={(value) => setUsage(value as Usage)}>
          <Tabs.List label={t("list.usage")}>
            {USAGES.map((each) => (
              <Tabs.Tab key={each} value={each}>
                {t(`list.${each}`)}
                <Tabs.Count>{usageCounts[each]}</Tabs.Count>
              </Tabs.Tab>
            ))}
          </Tabs.List>
        </Tabs>

        <Select.Input
          ariaLabel={t("list.kindFilter")}
          prefix={t("list.kindFilter")}
          placeholder={tCommon("filterAll")}
          className={styles.filterSelect}
          values={kinds}
          onValuesChange={(picked) => setKinds(ENUM_KINDS.filter((kind) => picked.includes(kind)))}
          options={ENUM_KINDS.map((kind) => ({ value: kind, label: t(`kind.${kind}`) }))}
        />

        <div className={styles.filtersRight}>
          {hasFilters && (
            <button type="button" onClick={clearFilters} className={styles.clearButton}>
              <X size={13} aria-hidden />
              {tCommon("clearFilters")}
              {hidden > 0 && (
                <span className={styles.hiddenCount}>{tCommon("hidden", { count: hidden })}</span>
              )}
            </button>
          )}
          <span className={styles.summary}>
            {t("list.summary", {
              count: enums.length,
              values: enums.reduce((sum, each) => sum + each.members.length, 0),
            })}
          </span>
        </div>
      </div>

      <div className={styles.table} role="table" aria-label={t("list.label")}>
        <div role="row" className={`${styles.row} ${styles.head}`}>
          <span role="columnheader">{t("list.col.enum")}</span>
          <span role="columnheader" className={styles.valuesCell}>
            {t("list.col.values")}
          </span>
          <span role="columnheader" className={styles.typeCell}>
            {t("list.col.type")}
          </span>
          <span role="columnheader">{t("list.col.usedBy")}</span>
          <span role="columnheader" className={styles.changedCell}>
            {t("list.col.changed")}
          </span>
          <span role="columnheader" />
        </div>
        {visible.length === 0 && <p className={styles.noMatch}>{t("list.noMatch")}</p>}
        {visible.map((definition) => {
          const count = countUses(uses, definition);
          const isNew = definition.id === newId;
          return (
            <div
              key={definition.id}
              role="row"
              className={`${styles.row} ${styles.body} ${isNew ? styles.isNew : ""}`}
              onClick={() => onOpen(definition.id)}>
              <span role="cell" className={styles.nameCell}>
                <span className={styles.nameLine}>
                  <button
                    type="button"
                    className={styles.name}
                    onClick={() => onOpen(definition.id)}>
                    {definition.name}
                  </button>
                  {isNew && <span className={styles.newBadge}>{t("list.new")}</span>}
                </span>
                {definition.description && (
                  <span className={styles.description}>{definition.description}</span>
                )}
              </span>
              <span role="cell" className={styles.valuesCell}>
                <EnumChips kind={definition.kind} members={definition.members} limit={4} />
              </span>
              <span role="cell" className={`${styles.muted} ${styles.typeCell}`}>
                {t("list.typeCount", {
                  kind: t(`kind.${definition.kind}`),
                  count: definition.members.length,
                })}
              </span>
              <span role="cell" className={count === 0 ? styles.unused : styles.muted}>
                {count === 0 ? t("list.notUsed") : t("list.places", { count })}
              </span>
              <span role="cell" className={`${styles.muted} ${styles.changedCell}`}>
                {formatTimeAgo(definition.updatedAt)}
              </span>
              <span
                role="cell"
                className={styles.menuCell}
                onClick={(event) => event.stopPropagation()}>
                <ContextMenu>
                  <ContextMenu.Trigger trigger="click" align="end">
                    <button
                      type="button"
                      className={styles.menuButton}
                      aria-label={t("list.options", { name: definition.name })}>
                      <MoreHorizontal size={16} />
                    </button>
                  </ContextMenu.Trigger>
                  <ContextMenu.Content>
                    <ContextMenu.Item
                      icon={<Pencil size={14} />}
                      onClick={() => onOpen(definition.id)}>
                      {t("list.open")}
                    </ContextMenu.Item>
                    <ContextMenu.DestructiveItem
                      icon={<Trash2 size={14} />}
                      onClick={() => onDelete(definition)}>
                      {t("delete.action")}
                    </ContextMenu.DestructiveItem>
                  </ContextMenu.Content>
                </ContextMenu>
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
