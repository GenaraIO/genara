"use client";

import { useEffect, useRef, useState } from "react";
import { Brain, ChevronRight } from "lucide-react";
import { useT, type Translate } from "@/i18n";
import styles from "./AssistantReasoning.module.scss";

type Props = {
  text: string;
  durationMs?: number;
  isStreaming: boolean;
};

const thoughtFor = (t: Translate<"assistant">, durationMs?: number): string => {
  if (!durationMs || durationMs < 1000) return t("reasoning.moment");
  const seconds = Math.round(durationMs / 1000);
  if (seconds < 60) return t("reasoning.seconds", { seconds });
  return t("reasoning.minutes", { minutes: Math.floor(seconds / 60), seconds: seconds % 60 });
};

export default function AssistantReasoning({ text, durationMs, isStreaming }: Props) {
  const t = useT("assistant");
  const [isOpen, setIsOpen] = useState(isStreaming);
  const [wasToggled, setWasToggled] = useState(false);
  const body = useRef<HTMLDivElement>(null);

  // Open while it thinks, closed once the answer starts — unless the reader said otherwise.
  useEffect(() => {
    if (!wasToggled) setIsOpen(isStreaming);
  }, [isStreaming, wasToggled]);

  useEffect(() => {
    if (isOpen && isStreaming) body.current?.scrollTo({ top: body.current.scrollHeight });
  }, [text, isOpen, isStreaming]);

  const toggle = () => {
    setWasToggled(true);
    setIsOpen(!isOpen);
  };

  return (
    <div className={styles.block}>
      <button
        type="button"
        className={styles.header}
        onClick={toggle}
        aria-expanded={isOpen}>
        <ChevronRight size={13} className={isOpen ? styles.caretOpen : styles.caret} />
        <Brain size={13} />
        <span className={isStreaming ? styles.labelLive : styles.label}>
          {isStreaming ? t("reasoning.thinking") : thoughtFor(t, durationMs)}
        </span>
      </button>
      {isOpen && (
        <div className={styles.body} ref={body}>
          {text.trim()}
        </div>
      )}
    </div>
  );
}
