"use client";

import { useState, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { Switch } from "@/components/ui";
import { useT } from "@/i18n";
import { RULE_SET_SUGGEST_LIMIT } from "@core/schemas/rule-set";
import { normalizeSuggestNames } from "../../model";
import styles from "./RuleSetEditor.module.scss";

type SuggestNamesProps = {
  setName: string;
  enabled: boolean;
  names: string[];
  onToggle: (enabled: boolean) => void;
  onChange: (names: string[]) => void;
};

const NAME_MAX = 100;

export default function SuggestNames({
  setName,
  enabled,
  names,
  onToggle,
  onChange,
}: SuggestNamesProps) {
  const t = useT("ruleSets");
  const [draft, setDraft] = useState("");
  const full = names.length >= RULE_SET_SUGGEST_LIMIT;

  const add = () => {
    const next = normalizeSuggestNames([...names, draft]);
    setDraft("");
    if (next.length !== names.length) onChange(next.slice(0, RULE_SET_SUGGEST_LIMIT));
  };

  const handleKey = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    add();
  };

  const example = names.find((name) => !name.includes("*"));

  return (
    <section className={styles.block}>
      <Switch
        checked={enabled}
        onChange={(event) => onToggle(event.target.checked)}
        label={t("suggest.switch")}
      />
      {enabled && (
        <>
          <span className={styles.subLabel}>{t("suggest.label")}</span>
          <div className={styles.chips}>
            {names.map((name) => (
              <span key={name} className={styles.chip}>
                {name}
                <button
                  type="button"
                  className={styles.chipRemove}
                  aria-label={t("suggest.remove", { name })}
                  onClick={() => onChange(names.filter((each) => each !== name))}>
                  <X size={12} aria-hidden />
                </button>
              </span>
            ))}
            {!full && (
              <span className={styles.chipInput}>
                <input
                  value={draft}
                  maxLength={NAME_MAX}
                  onChange={(event) => setDraft(event.target.value)}
                  onKeyDown={handleKey}
                  placeholder={t("suggest.placeholder")}
                  aria-label={t("suggest.input")}
                />
                <button
                  type="button"
                  className={styles.chipAdd}
                  disabled={!draft.trim()}
                  onClick={add}>
                  <Plus size={12} aria-hidden />
                  {t("suggest.add")}
                </button>
              </span>
            )}
          </div>
          <p className={styles.note}>
            {full
              ? t("suggest.limit", { max: RULE_SET_SUGGEST_LIMIT })
              : example
                ? t("suggest.hint", { name: example, set: setName })
                : t("suggest.hintEmpty")}
          </p>
        </>
      )}
    </section>
  );
}
