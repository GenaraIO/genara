"use client";

import type { ReactNode } from "react";
import { useT } from "@/i18n";
import styles from "./OverviewTab.module.scss";
import shared from "../shared/shared.module.scss";

const OverviewCardRoot = ({
  label,
  className = "",
  children,
}: {
  label: string;
  className?: string;
  children: ReactNode;
}) => (
  <section className={`${shared.card} ${className}`} aria-label={label}>
    {children}
  </section>
);

const OverviewCardHeader = ({
  title,
  count,
  children,
}: {
  title: string;
  count?: ReactNode;
  children?: ReactNode;
}) => (
  <div className={styles.cardHeader}>
    <h2 className={shared.cardTitle}>{title}</h2>
    {count !== undefined && <span className={shared.cardCount}>{count}</span>}
    {children && <span className={styles.cardAction}>{children}</span>}
  </div>
);

const OverviewCardViewAll = ({ onClick }: { onClick: () => void }) => {
  const t = useT("serviceDetail");
  return (
    <button type="button" className={shared.linkButton} onClick={onClick}>
      {t("card.viewAll")}
    </button>
  );
};

const OverviewCardShowAll = ({ label, onClick }: { label: string; onClick: () => void }) => (
  <button type="button" className={styles.showAll} onClick={onClick}>
    {label}
  </button>
);

OverviewCardRoot.displayName = "OverviewCard";
OverviewCardHeader.displayName = "OverviewCard.Header";
OverviewCardViewAll.displayName = "OverviewCard.ViewAll";
OverviewCardShowAll.displayName = "OverviewCard.ShowAll";

const OverviewCard = Object.assign(OverviewCardRoot, {
  Header: OverviewCardHeader,
  ViewAll: OverviewCardViewAll,
  ShowAll: OverviewCardShowAll,
});

export default OverviewCard;
