"use client";

import React from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { hasMessage, useT, type MessageKey } from "@/i18n";
import styles from "./SidebarNavigation.module.scss";

export interface NavigationItem {
  id: string;
  label: string;
  category?: string;
  pathname: string;
  icon: React.ReactNode;
  badge?: number;
}

interface SidebarNavigationProps {
  navigationItems: NavigationItem[];
  isCollapsed: boolean;
  showCategoryLabels?: boolean;
  hiddenCategoryLabels?: string[];
  categories: readonly string[];
  showActiveIndicator?: boolean;
}

export default function SidebarNavigation({
  navigationItems,
  isCollapsed,
  showCategoryLabels = true,
  hiddenCategoryLabels = [],
  categories,
  showActiveIndicator = true,
}: SidebarNavigationProps) {
  const t = useT("layout");
  const pathname = usePathname();
  const categoryLabel = (category: string) => {
    const key = `nav.category.${category}`;
    return hasMessage("layout", key) ? t(key as MessageKey<"layout">) : category.toUpperCase();
  };
  // Empty categories still means one flat group; the prop is required only so it is not forgotten.
  const sortedItemByCategory = (
    categories.length > 0
      ? categories.map((category) => navigationItems.filter((item) => item.category === category))
      : [navigationItems]
  ).filter((items) => items.length > 0);

  const isPrefixMatch = (itemPathname: string) =>
    pathname === itemPathname || pathname.startsWith(`${itemPathname}/`);

  const activeItemId = navigationItems.reduce<NavigationItem | null>((best, item) => {
    if (!isPrefixMatch(item.pathname)) return best;
    if (!best || item.pathname.length > best.pathname.length) return item;
    return best;
  }, null)?.id;

  return (
    <nav
      className={styles.navigation}
      style={
        {
          "--sidebar-active-indicator": showActiveIndicator ? "block" : "none",
        } as React.CSSProperties
      }>
      {sortedItemByCategory.map((group, index) => (
        <div className={styles.categoryGroup} key={index}>
          {showCategoryLabels && !hiddenCategoryLabels.includes(group[0].category ?? "") && (
            // Stays mounted while collapsed — unmounting it would skip the collapse transition.
            <span
              className={`${styles.categoryLabel} ${
                isCollapsed ? styles.categoryLabelHidden : ""
              }`}>
              {categoryLabel(group[0].category ?? "")}
            </span>
          )}

          <>
            {group.map((item) => {
              const isActive = item.id === activeItemId;

              return (
                <Link
                  key={item.id}
                  href={item.pathname}
                  className={`${styles.navLink} ${isActive ? styles.active : ""} ${
                    isCollapsed ? styles.collapsed : ""
                  }`}
                  title={isCollapsed ? item.label : undefined}>
                  {item.icon}
                  <span className={styles.label}>{item.label}</span>
                </Link>
              );
            })}
          </>
        </div>
      ))}
    </nav>
  );
}
