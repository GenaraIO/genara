"use client";

import { useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import {
  ASSISTANT_WIDTH_DEFAULT,
  ASSISTANT_WIDTH_MIN,
  assistantWidthMax,
  clampAssistantWidth,
  useAssistantPanel,
} from "../../store";
import { useT } from "@/i18n";
import styles from "./AssistantResizer.module.scss";

const KEY_STEP = 16;
const KEY_STEP_LARGE = 64;

export const applyAssistantWidth = (width: number) =>
  document.documentElement.style.setProperty("--assistant-width", `${width}px`);

export default function AssistantResizer() {
  const t = useT("assistant");
  const width = useAssistantPanel((state) => state.width);
  const setWidth = useAssistantPanel((state) => state.setWidth);
  const drag = useRef<{ startX: number; startWidth: number; current: number } | null>(null);
  const [dragging, setDragging] = useState(false);

  const viewport = typeof window === "undefined" ? 0 : window.innerWidth;
  const shown = clampAssistantWidth(width, viewport);

  const commit = (next: number) => {
    const clamped = clampAssistantWidth(next, window.innerWidth);
    applyAssistantWidth(clamped);
    setWidth(clamped);
  };

  const onPointerDown = (event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    // Without preventDefault the drag selects page text on its way across.
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { startX: event.clientX, startWidth: shown, current: shown };
    setDragging(true);
  };

  const onPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const state = drag.current;
    if (!state) return;
    // The store is written on release only; every move re-rendering the page makes the drag stutter.
    state.current = clampAssistantWidth(
      state.startWidth + state.startX - event.clientX,
      window.innerWidth,
    );
    applyAssistantWidth(state.current);
  };

  const onPointerEnd = () => {
    const state = drag.current;
    if (!state) return;
    drag.current = null;
    setDragging(false);
    commit(state.current);
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const step = event.shiftKey ? KEY_STEP_LARGE : KEY_STEP;
    const next: Record<string, number> = {
      ArrowLeft: shown + step,
      ArrowRight: shown - step,
      Home: ASSISTANT_WIDTH_MIN,
      End: assistantWidthMax(window.innerWidth),
    };
    if (!(event.key in next)) return;
    event.preventDefault();
    commit(next[event.key]);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={t("resize")}
      aria-valuenow={shown}
      aria-valuemin={ASSISTANT_WIDTH_MIN}
      aria-valuemax={assistantWidthMax(viewport)}
      tabIndex={0}
      className={styles.handle}
      data-dragging={dragging || undefined}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      onDoubleClick={() => commit(ASSISTANT_WIDTH_DEFAULT)}
      onKeyDown={onKeyDown}
    />
  );
}
