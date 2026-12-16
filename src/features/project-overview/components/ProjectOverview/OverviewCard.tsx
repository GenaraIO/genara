"use client";

import type { ReactNode } from "react";
import styles from "./ProjectOverview.module.scss";

const OverviewCardRoot = ({ label, children }: { label: string; children: ReactNode }) => (
  <section className={styles.card} aria-label={label}>
    {children}
  </section>
);
OverviewCardRoot.displayName = "OverviewCard";

const OverviewCardHeader = ({
  title,
  count,
  children,
}: {
  title: string;
  count?: string | number;
  children?: ReactNode;
}) => (
  <div className={styles.cardHeader}>
    <h2 className={styles.cardTitle}>{title}</h2>
    {count !== undefined && <span className={styles.cardCount}>{count}</span>}
    {children}
  </div>
);
OverviewCardHeader.displayName = "OverviewCard.Header";

const OverviewCardEmpty = ({
  title,
  text,
  children,
}: {
  title: string;
  text: string;
  children?: ReactNode;
}) => (
  <div className={styles.empty}>
    <span className={styles.emptyTitle}>{title}</span>
    <p className={styles.emptyText}>{text}</p>
    {children && <div className={styles.emptyActions}>{children}</div>}
  </div>
);
OverviewCardEmpty.displayName = "OverviewCard.Empty";

const OverviewCard = Object.assign(OverviewCardRoot, {
  Header: OverviewCardHeader,
  Empty: OverviewCardEmpty,
});

export default OverviewCard;
