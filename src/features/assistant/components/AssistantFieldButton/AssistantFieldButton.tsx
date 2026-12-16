"use client";

import { Sparkle } from "lucide-react";
import { useAssistantEnabled } from "../../config";
import { useAssistantScope } from "../../scope";
import { useAssistantChat, useAssistantPanel } from "../../store";
import { useT } from "@/i18n";
import styles from "./AssistantFieldButton.module.scss";

interface AssistantFieldButtonProps {
  fieldId: string;
  label: string;
}

export default function AssistantFieldButton({ fieldId, label }: AssistantFieldButtonProps) {
  const t = useT("assistant");
  const projectId = useAssistantScope((state) => state.projectId);
  const setOpen = useAssistantPanel((state) => state.setOpen);
  const suggestField = useAssistantChat((state) => state.suggestField);
  const isStreaming = useAssistantChat((state) => state.isStreaming);

  const enabled = useAssistantEnabled();

  if (!enabled) return null;

  return (
    <button
      type="button"
      className={styles.button}
      disabled={isStreaming}
      onClick={() => {
        setOpen(true);
        void suggestField(fieldId, projectId);
      }}
      aria-label={t("field.write", { label })}>
      <Sparkle size={12} aria-hidden="true" />
      {t("field.button")}
    </button>
  );
}
