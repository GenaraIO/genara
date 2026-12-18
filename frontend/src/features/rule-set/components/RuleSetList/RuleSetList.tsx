"use client";

import { useState } from "react";
import { Plus, Search } from "lucide-react";
import { useT } from "@/i18n";
import { countRules } from "../../model";
import type { RuleSet } from "../../types";
import styles from "./RuleSetList.module.scss";

type RuleSetListProps = {
  sets: RuleSet[];
  selectedId: string | null;
  isCreating: boolean;
  formatType: (type: string) => string;
  onSelect: (id: string) => void;
  onCreate: () => void;
};

const matchesQuery = (set: RuleSet, needle: string, typeLabel: string) =>
  [set.name, set.description ?? "", typeLabel].some((text) => text.toLowerCase().includes(needle));

export default function RuleSetList({
  sets,
  selectedId,
  isCreating,
  formatType,
  onSelect,
  onCreate,
}: RuleSetListProps) {
  const t = useT("ruleSets");
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const visible = needle
    ? sets.filter((set) => matchesQuery(set, needle, formatType(set.fieldType)))
    : sets;

  return (
    <nav className={styles.list} aria-label={t("list.label")}>
      <label className={styles.search}>
        <Search size={13} aria-hidden />
        <input
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          placeholder={t("list.search")}
          aria-label={t("list.search")}
        />
      </label>

      {visible.length === 0 && needle && (
        <p className={styles.note}>{t("list.noMatch", { query: query.trim() })}</p>
      )}

      {isCreating && (
        <div className={`${styles.row} ${styles.rowSelected}`} aria-current="true">
          <span className={styles.rowHead}>
            <span className={styles.rowName}>{t("list.new")}</span>
          </span>
          <span className={styles.rowMeta}>{t("list.unsaved")}</span>
        </div>
      )}

      {visible.map((set) => {
        const selected = !isCreating && set.id === selectedId;
        const usage = set.usedBy.length;
        return (
          <button
            key={set.id}
            type="button"
            className={`${styles.row} ${selected ? styles.rowSelected : ""}`}
            aria-pressed={selected}
            onClick={() => onSelect(set.id)}>
            <span className={styles.rowHead}>
              <span className={styles.rowName} title={set.name}>
                {set.name}
              </span>
              <span className={styles.typePill}>{formatType(set.fieldType)}</span>
            </span>
            <span className={styles.rowMeta}>
              {t("list.rules", { count: countRules(set.constraints) })}
              {" · "}
              {usage > 0 ? t("list.usedBy", { count: usage }) : t("list.unused")}
            </span>
          </button>
        );
      })}

      {!isCreating && (
        <button type="button" className={styles.create} onClick={onCreate}>
          <Plus size={13} aria-hidden />
          {t("list.new")}
        </button>
      )}
      <p className={styles.note}>{t("hint")}</p>
    </nav>
  );
}
