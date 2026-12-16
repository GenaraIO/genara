"use client";

import {
  cloneElement,
  createContext,
  isValidElement,
  useCallback,
  useContext,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactElement,
  type ReactNode,
  type RefObject,
  type SyntheticEvent,
} from "react";
import { createPortal } from "react-dom";
import styles from "./Tooltip.module.scss";

const OPEN_DELAY_MS = 150;
// Long enough to move the pointer from the trigger onto the tooltip without it closing.
const CLOSE_DELAY_MS = 100;
// Moving from one tooltip to the next within this window opens the next at once.
const WARM_WINDOW_MS = 400;
const GAP = 6;
const EDGE = 8;

let lastClosedAt = 0;

type Side = "top" | "bottom";

type TooltipContextValue = {
  id: string;
  open: boolean;
  triggerRef: RefObject<HTMLSpanElement | null>;
  show: (immediate: boolean) => void;
  hide: (immediate: boolean) => void;
};

const TooltipContext = createContext<TooltipContextValue | undefined>(undefined);

function useTooltipContext(): TooltipContextValue {
  const context = useContext(TooltipContext);
  if (!context) throw new Error("Tooltip components must be used within a Tooltip");
  return context;
}

const TooltipRoot = ({ children }: { children: ReactNode }) => {
  const id = useId();
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  const show = useCallback((immediate: boolean) => {
    clearTimeout(timer.current);
    if (immediate || Date.now() - lastClosedAt < WARM_WINDOW_MS) setOpen(true);
    else timer.current = setTimeout(() => setOpen(true), OPEN_DELAY_MS);
  }, []);

  const hide = useCallback((immediate: boolean) => {
    clearTimeout(timer.current);
    const close = () =>
      setOpen((was) => {
        if (was) lastClosedAt = Date.now();
        return false;
      });
    if (immediate) close();
    else timer.current = setTimeout(close, CLOSE_DELAY_MS);
  }, []);

  useEffect(() => () => clearTimeout(timer.current), []);

  useEffect(() => {
    if (!open) return;
    // Capture phase and preventDefault: Escape closes the tooltip, not the dialog it sits in.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      hide(true);
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [open, hide]);

  return (
    <TooltipContext.Provider value={{ id, open, triggerRef, show, hide }}>
      {children}
    </TooltipContext.Provider>
  );
};

const readFocusVisible = (element: Element): boolean => {
  try {
    return element.matches(":focus-visible");
  } catch {
    return true;
  }
};

type DescribedElement = ReactElement<{ "aria-describedby"?: string }>;

const TooltipTrigger = ({ children }: { children: ReactNode }) => {
  const { id, triggerRef, show, hide } = useTooltipContext();
  const described = isValidElement(children)
    ? cloneElement(children as DescribedElement, {
        "aria-describedby": [(children as DescribedElement).props["aria-describedby"], id]
          .filter(Boolean)
          .join(" "),
      })
    : children;
  return (
    <span
      ref={triggerRef}
      className={styles.trigger}
      onPointerEnter={(event) => event.pointerType !== "touch" && show(false)}
      onPointerLeave={() => hide(false)}
      onFocus={(event) => readFocusVisible(event.target) && show(true)}
      onBlur={() => hide(true)}>
      {described}
    </span>
  );
};
TooltipTrigger.displayName = "TooltipTrigger";

type Position = { top: number; left: number };

function placeContent(trigger: DOMRect, box: DOMRect, side: Side): Position {
  const above = trigger.top - box.height - GAP;
  const below = trigger.bottom + GAP;
  const fitsAbove = above >= EDGE;
  const fitsBelow = below + box.height <= window.innerHeight - EDGE;
  const useAbove = side === "top" ? fitsAbove || !fitsBelow : !fitsBelow && fitsAbove;
  const centred = trigger.left + trigger.width / 2 - box.width / 2;
  return {
    top: Math.max(useAbove ? above : below, EDGE),
    left: Math.min(Math.max(centred, EDGE), window.innerWidth - box.width - EDGE),
  };
}

const stopPropagation = (event: SyntheticEvent) => event.stopPropagation();

const TooltipContent = ({ children, side = "top" }: { children: ReactNode; side?: Side }) => {
  const { id, open, triggerRef, show, hide } = useTooltipContext();
  const ref = useRef<HTMLDivElement>(null);
  const [host, setHost] = useState<HTMLElement | null>(null);
  const [position, setPosition] = useState<Position | null>(null);

  // Inside an open dialog, so the pointer can rest on the tooltip: showModal() makes the rest inert.
  useEffect(() => setHost(triggerRef.current?.closest("dialog") ?? document.body), [triggerRef]);

  useLayoutEffect(() => {
    const node = ref.current;
    if (!node) return;
    const canPopover = typeof node.showPopover === "function";
    if (!open) {
      setPosition(null);
      if (canPopover && node.matches(":popover-open")) node.hidePopover();
      return;
    }
    // `manual` puts it in the top layer above any modal; set here, as the UA sheet hides a closed popover.
    if (canPopover) {
      node.setAttribute("popover", "manual");
      if (!node.matches(":popover-open")) node.showPopover();
    }
    const update = () => {
      const trigger = triggerRef.current?.getBoundingClientRect();
      if (trigger) setPosition(placeContent(trigger, node.getBoundingClientRect(), side));
    };
    update();
    window.addEventListener("scroll", update, true);
    window.addEventListener("resize", update);
    return () => {
      window.removeEventListener("scroll", update, true);
      window.removeEventListener("resize", update);
    };
  }, [open, side, triggerRef]);

  if (!host) return null;
  return createPortal(
    <div
      ref={ref}
      id={id}
      role="tooltip"
      hidden={!open}
      className={styles.content}
      style={position ?? { visibility: "hidden" }}
      onPointerEnter={() => show(true)}
      onPointerLeave={() => hide(false)}
      // A portal still bubbles React events to the trigger's parents: a click here must not press the row below.
      onClick={stopPropagation}
      onDoubleClick={stopPropagation}
      onMouseDown={stopPropagation}>
      {children}
    </div>,
    host,
  );
};
TooltipContent.displayName = "TooltipContent";

TooltipRoot.displayName = "Tooltip";

const Tooltip = Object.assign(TooltipRoot, {
  Trigger: TooltipTrigger,
  Content: TooltipContent,
});

export default Tooltip;
