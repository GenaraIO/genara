"use client";

import { Skeleton } from "@/components/ui";
import { useT } from "@/i18n";
import { CardGridSkeleton, HistoryFeedSkeleton, ListRowsSkeleton } from "./SkeletonParts";
import styles from "./ProjectSkeleton.module.scss";

export type ProjectSkeletonVariant = "overview" | "list" | "cards" | "history";

function HeaderSkeleton({ actions }: { actions: number }) {
  return (
    <div className={styles.header}>
      <div className={styles.headerText}>
        <Skeleton.Bone width={200} height={26} />
        <Skeleton.Bone width={320} height={14} />
      </div>
      <div className={styles.headerActions}>
        {Array.from({ length: actions }, (_, index) => (
          <Skeleton.Bone key={index} shape="box" width={150} height={38} />
        ))}
      </div>
    </div>
  );
}

function OverviewBody() {
  return (
    <>
      <div className={styles.statsGrid}>
        {[0, 1, 2, 3].map((stat) => (
          <div key={stat} className={styles.statCard}>
            <Skeleton.Bone shape="box" width={40} height={40} />
            <div className={styles.stack}>
              <Skeleton.Bone width={42} height={20} />
              <Skeleton.Bone width={68} />
            </div>
          </div>
        ))}
      </div>
      <div className={styles.mainGrid}>
        {[0, 1].map((card) => (
          <div key={card} className={styles.card}>
            <Skeleton.Bone width="45%" height={15} />
            <Skeleton.Bone height={13} />
            <Skeleton.Bone height={13} />
            <Skeleton.Bone width="70%" height={13} />
          </div>
        ))}
      </div>
    </>
  );
}

function ToolbarSkeleton({ filters }: { filters: number[] }) {
  return (
    <div className={styles.toolbar}>
      {filters.map((width, index) => (
        <Skeleton.Bone key={index} shape="box" width={width} height={36} />
      ))}
      <span className={styles.spacer} />
      <Skeleton.Bone shape="box" width={220} height={36} />
    </div>
  );
}

/** The project page's outline while it loads, shaped like the page that will appear. */
export default function ProjectSkeleton({
  variant = "overview",
}: {
  variant?: ProjectSkeletonVariant;
}) {
  const t = useT("project");
  return (
    <Skeleton label={t("skeleton")} className={styles.page}>
      <HeaderSkeleton actions={variant === "list" || variant === "cards" ? 1 : 0} />
      {variant === "overview" && <OverviewBody />}
      {variant === "list" && (
        <>
          <ToolbarSkeleton filters={[300, 220]} />
          <ListRowsSkeleton />
        </>
      )}
      {variant === "cards" && (
        <>
          <div className={styles.tabs}>
            <Skeleton.Bone width={70} height={16} />
            <Skeleton.Bone width={80} height={16} />
          </div>
          <ToolbarSkeleton filters={[300, 60, 70, 70]} />
          <CardGridSkeleton />
        </>
      )}
      {variant === "history" && (
        <>
          <ToolbarSkeleton filters={[110, 100, 110]} />
          <HistoryFeedSkeleton />
        </>
      )}
    </Skeleton>
  );
}
