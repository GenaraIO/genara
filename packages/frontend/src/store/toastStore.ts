import { create } from "zustand";
import { devtools } from "zustand/middleware";

export type ToastVariant = "error" | "success" | "warning" | "info" | "running";

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastOptions {
  duration?: number;
  action?: ToastAction;
  /** Second line: the number and the reach of what happened. */
  detail?: string;
  /** 0..1 — renders the determinate bar along the bottom edge. */
  progress?: number;
}

export interface ToastData {
  id: string;
  message: string;
  detail?: string;
  variant: ToastVariant;
  duration: number;
  isLeaving: boolean;
  action?: ToastAction;
  progress?: number;
}

const DEFAULT_DURATION_MS = 5000;
const LEAVE_ANIMATION_MS = 120;
export const MAX_VISIBLE = 3;

let toastCounter = 0;

// Timers live here: toasts beyond MAX_VISIBLE unmount, and a mounted-only timer would never fire.
interface Countdown {
  handle: ReturnType<typeof setTimeout> | null;
  remaining: number;
  startedAt: number;
}
const countdowns = new Map<string, Countdown>();

interface ToastState {
  toasts: ToastData[];

  show: (message: string, variant?: ToastVariant, options?: ToastOptions) => string;
  update: (id: string, patch: Partial<Omit<ToastData, "id">>) => void;
  pause: (id: string) => void;
  resume: (id: string) => void;
  dismiss: (id: string) => void;
  remove: (id: string) => void;
}

export const useToastStore = create<ToastState>()(
  devtools(
    (set, get) => ({
      toasts: [],

      show: (message, variant = "info", options = {}) => {
        const id = `toast-${++toastCounter}`;
        const {
          duration = variant === "running" ? Infinity : DEFAULT_DURATION_MS,
          action,
          detail,
          progress,
        } = options;
        set((state) => ({
          toasts: [
            ...state.toasts,
            { id, message, detail, variant, duration, isLeaving: false, action, progress },
          ],
        }));
        countdowns.set(id, { handle: null, remaining: duration, startedAt: 0 });
        get().resume(id);
        return id;
      },

      update: (id, patch) => {
        const before = get().toasts.find((t) => t.id === id);
        if (!before) return;
        // A run that settles into success/error must start expiring; until then it had no timer.
        const settles =
          before.variant === "running" && !!patch.variant && patch.variant !== "running";
        const duration = settles ? (patch.duration ?? DEFAULT_DURATION_MS) : undefined;
        set((state) => ({
          toasts: state.toasts.map((t) =>
            t.id === id ? { ...t, ...patch, ...(duration !== undefined && { duration }) } : t,
          ),
        }));
        if (duration !== undefined) {
          countdowns.set(id, { handle: null, remaining: duration, startedAt: 0 });
          get().resume(id);
        }
      },

      pause: (id) => {
        const countdown = countdowns.get(id);
        if (!countdown?.handle) return;
        clearTimeout(countdown.handle);
        countdown.handle = null;
        countdown.remaining = Math.max(0, countdown.remaining - (Date.now() - countdown.startedAt));
      },

      resume: (id) => {
        const countdown = countdowns.get(id);
        // setTimeout clamps a non-finite delay to 1ms, so an "until dismissed" toast needs no timer.
        if (!countdown || countdown.handle || !Number.isFinite(countdown.remaining)) return;
        countdown.startedAt = Date.now();
        countdown.handle = setTimeout(() => get().dismiss(id), countdown.remaining);
      },

      dismiss: (id) => {
        const target = get().toasts.find((t) => t.id === id);
        if (!target || target.isLeaving) return;
        get().pause(id);
        set((state) => ({
          toasts: state.toasts.map((t) => (t.id === id ? { ...t, isLeaving: true } : t)),
        }));
        setTimeout(() => get().remove(id), LEAVE_ANIMATION_MS);
      },

      remove: (id) => {
        countdowns.delete(id);
        set((state) => ({ toasts: state.toasts.filter((t) => t.id !== id) }));
      },
    }),
    { name: "toast-store" },
  ),
);

/** Imperative helpers usable outside React components (e.g. in stores). */
export const toast = {
  error: (message: string, options?: ToastOptions) =>
    useToastStore.getState().show(message, "error", options),
  success: (message: string, options?: ToastOptions) =>
    useToastStore.getState().show(message, "success", options),
  warning: (message: string, options?: ToastOptions) =>
    useToastStore.getState().show(message, "warning", options),
  info: (message: string, options?: ToastOptions) =>
    useToastStore.getState().show(message, "info", options),
  running: (message: string, options?: ToastOptions) =>
    useToastStore.getState().show(message, "running", options),
  update: (id: string, patch: Partial<Omit<ToastData, "id">>) =>
    useToastStore.getState().update(id, patch),
  dismiss: (id: string) => useToastStore.getState().dismiss(id),
};
