"use client";

import { useEffect } from "react";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { Sparkles } from "lucide-react";
import { useAssistantEnabled } from "../../config";
import { setAssistantQueryClient } from "../../queryAccess";
import { useAssistantScope } from "../../scope";
import { clampAssistantWidth, useAssistantPanel } from "../../store";
import AssistantPanel from "../AssistantPanel";
import AssistantResizer, { applyAssistantWidth } from "../AssistantResizer";
import { useT } from "@/i18n";
import styles from "./AssistantDock.module.scss";

export default function AssistantDock() {
  const t = useT("assistant");
  const isOpen = useAssistantPanel((state) => state.isOpen);
  const setOpen = useAssistantPanel((state) => state.setOpen);
  const width = useAssistantPanel((state) => state.width);
  const projectId = useAssistantScope((state) => state.projectId);
  const pathname = usePathname();
  const queryClient = useQueryClient();

  useEffect(() => {
    setAssistantQueryClient(queryClient);
  }, [queryClient]);
  // Hidden on the full chat page, which already shows the same thread.
  const enabled = useAssistantEnabled() && !pathname.endsWith("/assistant");

  useEffect(() => {
    document.documentElement.setAttribute("data-assistant", enabled && isOpen ? "open" : "closed");
  }, [enabled, isOpen]);

  useEffect(() => {
    const apply = () => applyAssistantWidth(clampAssistantWidth(width, window.innerWidth));
    apply();
    window.addEventListener("resize", apply);
    return () => window.removeEventListener("resize", apply);
  }, [width]);

  if (!enabled) return null;

  if (!isOpen) {
    return (
      <button
        type="button"
        className={styles.launcher}
        onClick={() => setOpen(true)}
        aria-label={t("dock.open")}>
        <Sparkles size={18} />
      </button>
    );
  }

  return (
    <div className={styles.dock}>
      <AssistantResizer />
      <AssistantPanel projectId={projectId}>
        <AssistantPanel.Header>
          <AssistantPanel.Settings />
        </AssistantPanel.Header>
        <AssistantPanel.Messages />
        <AssistantPanel.Composer />
      </AssistantPanel>
    </div>
  );
}
