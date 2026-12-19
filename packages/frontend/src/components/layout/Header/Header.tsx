"use client";
import { Search, PanelLeft, Settings } from "lucide-react";
import Link from "next/link";
import styles from "./Header.module.scss";
import { PROJECT_NAME } from "@core/utils/constants";
import { ROUTES, type ProjectRef } from "@/utils/routes";
import ProjectSwitcher from "./ProjectSwitcher";
import type { ProjectResponse } from "@/features/project";
import { SettingsModal } from "@/features/settings";
import { closeSettings, openSettings, showSettingsSection, useSettingsSection } from "@/store/settingsModalStore";
import { ErrorBoundary, Logo } from "@/components/ui";
import { useT } from "@/i18n";

export interface HeaderProps {
  projects?: ProjectResponse[];
  currentProjectRef?: ProjectRef;
  onProjectChange?: (ref: ProjectRef) => void;
  onToggleSidebar?: () => void;
  isSidebarCollapsed?: boolean;
  onOpenSearch?: () => void;
}

export default function Header({
  projects,
  currentProjectRef,
  onProjectChange,
  onToggleSidebar,
  isSidebarCollapsed,
  onOpenSearch,
}: HeaderProps) {
  const t = useT("layout");
  const settingsSection = useSettingsSection();

  return (
    <header className={styles.header}>
      <div className={styles.headerContent}>
        <div className={styles.headerLeft}>
          {onToggleSidebar && (
            <button
              onClick={onToggleSidebar}
              className={styles.sidebarToggleButton}
              title={isSidebarCollapsed ? t("header.showSidebar") : t("header.hideSidebar")}>
              <PanelLeft size={18} />
            </button>
          )}
          <Link href={ROUTES.projects} className={styles.headerTitleWrapper}>
            <Logo size={26} title={PROJECT_NAME} className={styles.headerLogo} />
            <h1 className={styles.headerTitle}>{PROJECT_NAME}</h1>
          </Link>

          {currentProjectRef && projects && projects.length > 0 && (
            <div data-component="project-selector" className={styles.projectSwitcherSlot}>
              <ProjectSwitcher
                projects={projects}
                currentProjectRef={currentProjectRef}
                onSelect={onProjectChange}
              />
            </div>
          )}
        </div>

        <div className={styles.headerActions}>
          {currentProjectRef && onOpenSearch && (
            <button
              className={styles.searchButton}
              title={t("header.searchTitle")}
              onClick={onOpenSearch}>
              <Search size={16} />
              <span>{t("header.search")}</span>
              <kbd className={styles.searchKeyboard}>{t("header.searchKeys")}</kbd>
            </button>
          )}

          <button
            className={styles.notificationButtonCompact}
            title={t("header.settings")}
            aria-label={t("header.settings")}
            onClick={() => openSettings("appearance")}>
            <Settings size={18} />
          </button>
        </div>
      </div>

      {settingsSection !== null && (
        // Toast, not inline: a crashed dialog has no close button, and the hash would reopen it.
        <ErrorBoundary
          label="Settings"
          variant="toast"
          code="ERR_CLIENT_SETTINGS_SECTION_UNAVAILABLE"
          onError={closeSettings}>
          <SettingsModal
            section={settingsSection === "" ? "appearance" : settingsSection}
            onSectionChange={showSettingsSection}
            onClose={closeSettings}
          />
        </ErrorBoundary>
      )}
    </header>
  );
}
