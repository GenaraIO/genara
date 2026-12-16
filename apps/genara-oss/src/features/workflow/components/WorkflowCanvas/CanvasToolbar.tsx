"use client";

import { useEffect } from "react";
import { Hand, MousePointer2, Redo2, Undo2 } from "lucide-react";
import { useT } from "@/i18n";
import styles from "./WorkflowCanvas.module.scss";

export type CanvasTool = "select" | "hand";

const TOOLS = [
  { tool: "select", key: "v", Icon: MousePointer2 },
  { tool: "hand", key: "h", Icon: Hand },
] as const;

const isTyping = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

export type CanvasHistory = {
  canUndo: boolean;
  canRedo: boolean;
  onUndo: () => void;
  onRedo: () => void;
};

interface CanvasToolbarProps {
  tool: CanvasTool;
  onChange: (tool: CanvasTool) => void;
  history: CanvasHistory;
}

export default function CanvasToolbar({ tool, onChange, history }: CanvasToolbarProps) {
  const t = useT("workflow");
  const { onUndo, onRedo } = history;

  // Ctrl/Cmd+Z steps back, Ctrl/Cmd+Shift+Z or Ctrl/Cmd+Y forward; a text field keeps its own undo.
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey || isTyping(event.target)) return;
      const key = event.key.toLowerCase();
      const isRedo = key === "y" || (key === "z" && event.shiftKey);
      if (key !== "z" && !isRedo) return;
      event.preventDefault();
      if (isRedo) onRedo();
      else onUndo();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onUndo, onRedo]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey || isTyping(event.target)) return;
      const match = TOOLS.find((entry) => entry.key === event.key.toLowerCase());
      if (match) onChange(match.tool);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onChange]);

  return (
    <div className={styles.toolbar} role="toolbar" aria-label={t("tools")}>
      {TOOLS.map(({ tool: value, key, Icon }) => (
        <button
          key={value}
          type="button"
          className={`${styles.toolButton} ${tool === value ? styles.toolButtonActive : ""}`}
          aria-pressed={tool === value}
          aria-label={t(`tool.${value}`)}
          title={t("tool.shortcut", { label: t(`tool.${value}`), key: key.toUpperCase() })}
          onClick={() => onChange(value)}>
          <Icon size={15} strokeWidth={1.8} />
        </button>
      ))}
      <span className={styles.toolDivider} aria-hidden />
      <button
        type="button"
        className={styles.toolButton}
        aria-label={t("undo")}
        title={t("undoHint")}
        disabled={!history.canUndo}
        onClick={onUndo}>
        <Undo2 size={15} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        className={styles.toolButton}
        aria-label={t("redo")}
        title={t("redoHint")}
        disabled={!history.canRedo}
        onClick={onRedo}>
        <Redo2 size={15} strokeWidth={1.8} />
      </button>
    </div>
  );
}
