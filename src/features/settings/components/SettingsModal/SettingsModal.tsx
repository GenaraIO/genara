"use client";

import { type ReactNode, useRef } from "react";
import { ArrowLeft, ChevronRight, Palette, Sparkles, Trash2, X } from "lucide-react";
import { ErrorBoundary, useModalDialog } from "@/components/ui";
import { useT, type MessageKey } from "@/i18n";
import { AssistantSettings } from "@/features/assistant";
import { ProjectTrash } from "@/features/project";
import { useSettingsSection } from "@/store/settingsModalStore";
import AppearanceSection from "../AppearanceSection/AppearanceSection";
import styles from "./SettingsModal.module.scss";

interface Section {
  id: string;
  icon: ReactNode;
  render: (_goTo: (_id: string) => void, _requested: string) => ReactNode;
}

const SECTIONS: Section[] = [
  {
    id: "appearance",
    icon: <Palette size={17} />,
    render: () => <AppearanceSection />,
  },
  {
    id: "assistant",
    icon: <Sparkles size={17} />,
    render: () => (
      <div className={styles.cardStack}>
        <AssistantSettings.Connection />
        <AssistantSettings.Behaviour />
        <AssistantSettings.Servers />
      </div>
    ),
  },
  {
    id: "trash",
    icon: <Trash2 size={17} />,
    render: () => <ProjectTrash />,
  },
];

const labelKey = (id: string) => `section.${id}` as MessageKey<"settings">;
const leadKey = (id: string) => `section.${id}.lead` as MessageKey<"settings">;

// Controlled by the URL hash, not local state, so a section like `#settings/security` stays linkable.
export default function SettingsModal({
  section = "appearance",
  onSectionChange,
  onClose,
}: {
  section?: string;
  onSectionChange: (id: string) => void;
  onClose: () => void;
}) {
  const t = useT("settings");
  const shown = section;
  const active = SECTIONS.find((entry) => entry.id === shown) ?? SECTIONS[0];

  // The heading, not the first rail item: a focused item looks selected though another section is open.
  const dialog = useModalDialog(onClose, { initialFocus: "[data-dialog-title]" });
  const modalRef = useRef<HTMLDivElement>(null);
  // The raw hash, not the prop: an empty section is the phone's section list, wider screens show profile.
  const view = useSettingsSection() === "" ? "list" : "section";

  // Under 768px the whole panel scrolls, so a newly picked section has to start at the top.
  const showSection = (id: string) => {
    const modal = modalRef.current;
    if (modal) modal.scrollTop = 0;
    onSectionChange(id);
    // Drilling in or out hides the pressed button; the heading takes the focus instead.
    if (modal && (id === "" || view === "list")) {
      requestAnimationFrame(() => modal.querySelector<HTMLElement>("[data-dialog-title]")?.focus());
    }
  };

  return (
    <dialog className={styles.backdrop} aria-label={t("modal.label")} {...dialog}>
      <div
        className={styles.modal}
        ref={modalRef}
        data-view={view}
        onClick={(e) => e.stopPropagation()}>
        <aside className={styles.rail}>
          <span className={styles.railLabel}>{t("modal.rail")}</span>
          <nav className={styles.railNav}>
            {SECTIONS.map((entry) => (
              <button
                key={entry.id}
                type="button"
                className={`${styles.railItem} ${entry.id === active.id ? styles.railItemActive : ""}`}
                aria-current={entry.id === active.id ? "page" : undefined}
                onClick={() => showSection(entry.id)}>
                {entry.icon}
                {t(labelKey(entry.id))}
                <ChevronRight size={18} className={styles.railChevron} aria-hidden />
              </button>
            ))}
          </nav>
        </aside>

        <div className={styles.content}>
          <header className={styles.contentHeader}>
            <button
              type="button"
              className={styles.backButton}
              onClick={() => showSection("")}
              aria-label={t("modal.back")}>
              <ArrowLeft size={20} />
            </button>
            <div>
              <h2 className={styles.contentTitle} tabIndex={-1} data-dialog-title>
                <span className={styles.sectionTitle}>{t(labelKey(active.id))}</span>
                <span className={styles.listTitle}>{t("modal.title")}</span>
              </h2>
              <p className={styles.contentLead}>{t(leadKey(active.id))}</p>
            </div>
            <button
              type="button"
              className={styles.closeButton}
              onClick={onClose}
              aria-label={t("modal.close")}>
              <X size={18} />
            </button>
          </header>

          {/* Keyed per section: a new section starts at the top, not at the last one's scroll offset. */}
          <div className={styles.contentBody} key={active.id}>
            {/* Keyed per section: switching tabs resets it, and a crash keeps the rail and close button usable. */}
            <ErrorBoundary
              key={active.id}
              label={active.id}
              code="ERR_CLIENT_SETTINGS_SECTION_UNAVAILABLE">
              {active.render(showSection, section)}
            </ErrorBoundary>
          </div>
        </div>
      </div>
    </dialog>
  );
}
