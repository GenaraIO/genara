"use client";

import { useCallback, useEffect, type KeyboardEvent, type RefObject } from "react";

const ITEM_SELECTOR =
  '[role="menuitem"]:not([aria-disabled="true"]), [role="option"]:not([aria-disabled="true"])';
const CHOSEN_SELECTOR = '[aria-selected="true"]:not([aria-disabled="true"])';

const isTextField = (target: EventTarget) =>
  target instanceof HTMLElement && (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName));

const collectItems = (menu: HTMLElement | null) =>
  menu ? Array.from(menu.querySelectorAll<HTMLElement>(ITEM_SELECTOR)) : [];

function findTypeaheadTarget(items: HTMLElement[], current: number, key: string) {
  const char = key.toLowerCase();
  const ordered = [...items.slice(current + 1), ...items.slice(0, current + 1)];
  return ordered.find((item) => item.textContent?.trim().toLowerCase().startsWith(char));
}

function pickTarget(items: HTMLElement[], current: number, key: string): HTMLElement | undefined {
  if (key === "ArrowDown") return items[(current + 1) % items.length];
  if (key === "ArrowUp") return items[(current - 1 + items.length) % items.length];
  if (key === "Home") return items[0];
  if (key === "End") return items[items.length - 1];
  return undefined;
}

/**
 * Keyboard model of the WAI-ARIA menu button: focus moves into the open menu, arrows/Home/End move it,
 * Enter/Space activate, Escape closes, typing a letter jumps to the next item starting with it.
 * Focus returns to where it was before the menu opened, unless an action moved it elsewhere.
 */
export function useMenuKeys(menuRef: RefObject<HTMLElement | null>, isOpen: boolean, close: () => void) {
  useEffect(() => {
    if (!isOpen) return;
    const menu = menuRef.current;
    // An autofocused field inside the menu (a search) keeps the focus, and the place to return to is unknown.
    const fieldFocused = !!menu?.contains(document.activeElement);
    const returnTo = !fieldFocused && document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (!fieldFocused) (menu?.querySelector<HTMLElement>(CHOSEN_SELECTOR) ?? collectItems(menu)[0])?.focus({ preventScroll: true });
    return () => {
      // The focused item has unmounted; a dialog the action opened has already taken focus otherwise.
      const lost = !document.activeElement || document.activeElement === document.body;
      if (lost && returnTo?.isConnected) returnTo.focus({ preventScroll: true });
    };
  }, [isOpen, menuRef]);

  return useCallback(
    (event: KeyboardEvent<HTMLElement>) => {
      if (event.defaultPrevented) return;
      const items = collectItems(menuRef.current);
      const current = items.indexOf(document.activeElement as HTMLElement);
      if (event.key === "Escape") {
        // Keeps a surrounding dialog open: Escape belongs to the menu first.
        event.preventDefault();
        event.stopPropagation();
        close();
        return;
      }
      if (event.key === "Tab") {
        close();
        return;
      }
      // A field in the menu owns its own typing, arrows and Enter.
      if (isTextField(event.target)) return;
      if ((event.key === "Enter" || event.key === " ") && current >= 0) {
        event.preventDefault();
        items[current].click();
        return;
      }
      if (items.length === 0) return;
      const isLetter = event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;
      const target = isLetter ? findTypeaheadTarget(items, current, event.key) : pickTarget(items, current, event.key);
      if (!target) return;
      event.preventDefault();
      target.focus({ preventScroll: true });
    },
    [close, menuRef],
  );
}
