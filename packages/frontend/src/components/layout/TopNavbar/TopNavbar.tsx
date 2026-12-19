"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ROUTES } from "@/utils/routes";
import { Home, Search, Bell, User } from "lucide-react";
import styles from "./TopNavbar.module.scss";
import { PROJECT_NAME } from "@core/utils/constants";
import { Logo } from "@/components/ui";

interface NavigationItem {
  id: string;
  label: string;
  path: string;
}

interface TopNavbarProps {
  projectId: string;
  projectName: string;
  navigationItems?: NavigationItem[];
}

export default function TopNavbar({
  projectId,
  projectName,
  navigationItems = [],
}: TopNavbarProps) {
  const pathname = usePathname();

  const currentPageLabel = navigationItems.find(
    (item) => pathname.includes(item.path) && item.path !== "",
  )?.label;

  return (
    <header className={styles.header}>
      <div className={styles.title}>
        <Logo size={22} title={PROJECT_NAME} />
        {PROJECT_NAME}
      </div>

      <div className={styles.breadcrumbContainer}>
        <div className={styles.breadcrumb}>
          <Link href={ROUTES.projects} className={styles.breadcrumbLink} title="Home">
            <Home size={16} />
          </Link>
          <span className={styles.breadcrumbSeparator}>/</span>
          <span className={styles.breadcrumbText}>{projectName}</span>
          {pathname !== `/project/${projectId}` && currentPageLabel && (
            <>
              <span className={styles.breadcrumbSeparator}>/</span>
              <span className={styles.breadcrumbCurrent}>{currentPageLabel}</span>
            </>
          )}
        </div>
      </div>

      <div className={styles.rightActions}>
        <button className={styles.searchButton} title="Search (Ctrl+K)">
          <Search size={14} />
          <span>Search</span>
          <kbd className={styles.searchKeyboard}>Ctrl K</kbd>
        </button>

        <button className={styles.notificationButton} title="Notifications">
          <Bell size={18} />
        </button>

        <div className={styles.profileAvatar} title="Profile">
          <User size={16} color="#fff" />
        </div>
      </div>
    </header>
  );
}
