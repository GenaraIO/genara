"use client";

import { useState, type FormEvent } from "react";
import { Check } from "lucide-react";
import { Textbox } from "@/components/ui";
import { useAssistantAsk } from "../../askUser";
import { useT } from "@/i18n";
import styles from "./AssistantChoice.module.scss";

export default function AssistantChoice() {
  const t = useT("assistant");
  const pending = useAssistantAsk((state) => state.pending);
  const answer = useAssistantAsk((state) => state.answer);
  const [picked, setPicked] = useState<string[]>([]);
  const [own, setOwn] = useState("");

  if (!pending) return null;

  const toggle = (label: string) => {
    if (!pending.multiSelect) {
      answer([label]);
      setPicked([]);
      return;
    }
    setPicked((current) =>
      current.includes(label) ? current.filter((entry) => entry !== label) : [...current, label],
    );
  };

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const own_ = own.trim();
    const all = own_ ? [...picked, own_] : picked;
    if (!all.length) return;
    answer(all);
    setPicked([]);
    setOwn("");
  };

  return (
    <form className={styles.card} onSubmit={submit}>
      <p className={styles.question}>{pending.question}</p>
      <div className={styles.options}>
        {pending.options.map((option) => (
          <button
            key={option.label}
            type="button"
            aria-pressed={picked.includes(option.label)}
            className={`${styles.option} ${picked.includes(option.label) ? styles.picked : ""}`}
            onClick={() => toggle(option.label)}>
            <span className={styles.optionLabel}>
              {pending.multiSelect && picked.includes(option.label) && <Check size={13} />}
              {option.label}
            </span>
            {option.description && (
              <span className={styles.optionHint}>{option.description}</span>
            )}
          </button>
        ))}
      </div>

      <div className={styles.ownRow}>
        <Textbox.InputWrapper className="input-secondary">
          <Textbox.Input
            value={own}
            placeholder={t("choice.own")}
            onChange={(event) => setOwn(event.target.value)}
          />
        </Textbox.InputWrapper>
        {(pending.multiSelect || own.trim()) && (
          <button type="submit" className={`cta-button ${styles.send}`} disabled={!picked.length && !own.trim()}>
            {t("choice.send")}
          </button>
        )}
      </div>
    </form>
  );
}
