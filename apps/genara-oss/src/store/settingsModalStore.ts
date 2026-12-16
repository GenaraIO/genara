"use client";

import { closeModal, moveModal, openModal, useModalDetail, withModals } from "./modalRoute";

/** Account settings live in the hash, so the section is linkable and the back button closes it. */
export const SETTINGS_MODAL = "settings";

export const openSettings = (section: string) => openModal(SETTINGS_MODAL, section);
export const closeSettings = () => closeModal(SETTINGS_MODAL);

/** Switching tabs inside the open dialog: the URL follows, the history does not grow. */
export const showSettingsSection = (section: string) => moveModal(SETTINGS_MODAL, section);

/** The open section, or null when settings are closed. */
export const useSettingsSection = (): string | null => useModalDetail(SETTINGS_MODAL);

/** For a push that leaves the page and lands with settings open: `/projects#settings/billing`. */
export const settingsAt = (path: string, section: string): string =>
  withModals(path, { name: SETTINGS_MODAL, detail: section });
