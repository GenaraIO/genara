"use client";

import { useState } from "react";
import { Plus, Search } from "lucide-react";
import { Textbox } from "@/components/ui";
import { useT } from "@/i18n";
import type { EnumResponse } from "@core/schemas/enum";
import type { EnumUse } from "../../model";
import styles from "./EnumSideList.module.scss";

type Props = {
  enums: EnumResponse[];
  uses: Map<string, EnumUse[]>;
  selectedId: string;
  onSelect: (id: string) => void;
  onCreate: () => void;
};

/** All enums next to the editor, to jump between them. */
export default function EnumSideList({ enums, uses, selectedId, onSelect, onCreate }: Props) {
  const t = useT("enum");
  const [query, setQuery] = useState("");
  const needle = query.trim().toLowerCase();
  const visible = [...enums]
    .sort((a, b) => a.name.localeCompare(b.name))
    .filter(
      (definition) =>
        !needle ||
        definition.name.toLowerCase().includes(needle) ||
        definition.members.some((member) => String(member.value).toLowerCase().includes(needle)),
    );

  return (
    <nav className={styles.list} aria-label={t("side.label")}>
      <Textbox.InputWrapper>
        <Search size={13} aria-hidden />
        <Textbox.Input
          aria-label={t("list.search")}
          placeholder={t("list.search")}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </Textbox.InputWrapper>
      {visible.map((definition) => {
        const count = uses.get(definition.id)?.length ?? 0;
        const selected = definition.id === selectedId;
        return (
          <button
            key={definition.id}
            type="button"
            aria-pressed={selected}
            className={`${styles.row} ${selected ? styles.rowSelected : ""}`}
            onClick={() => onSelect(definition.id)}>
            <span className={styles.name}>{definition.name}</span>
            <span className={styles.meta}>
              {t("side.meta", {
                count: definition.members.length,
                uses: count === 0 ? t("side.unused") : t("side.usedIn", { count }),
              })}
            </span>
          </button>
        );
      })}
      <button type="button" className={styles.create} onClick={onCreate}>
        <Plus size={13} aria-hidden />
        {t("create")}
      </button>
    </nav>
  );
}
