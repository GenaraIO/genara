"use client";

import { Skeleton } from "@/components/ui";
import styles from "./ProjectSkeleton.module.scss";

const ROW_TEXT_WIDTHS = ["42%", "55%", "38%", "60%", "47%", "33%"];

/** Rows of an entity list: name and description left, counts and actions right. */
export function ListRowsSkeleton({ rows = 4 }: { rows?: number }) {
  return (
    <div className={styles.listFrame}>
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className={styles.listRow}>
          <div className={styles.stack}>
            <Skeleton.Bone width={140} height={16} />
            <Skeleton.Bone width={ROW_TEXT_WIDTHS[index % ROW_TEXT_WIDTHS.length]} height={13} />
          </div>
          <span className={styles.spacer} />
          <Skeleton.Bone width={90} height={13} />
          <Skeleton.Bone width={60} height={13} />
          <Skeleton.Bone shape="box" width={16} height={16} />
        </div>
      ))}
    </div>
  );
}

/** Cards in two columns: name and count, a description, a few field lines and a footer. */
export function CardGridSkeleton({ cards = 4 }: { cards?: number }) {
  return (
    <div className={styles.cardGrid}>
      {Array.from({ length: cards }, (_, index) => (
        <div key={index} className={styles.card}>
          <div className={styles.cardHead}>
            <Skeleton.Bone width={110} height={15} />
            <span className={styles.spacer} />
            <Skeleton.Bone width={48} />
          </div>
          <Skeleton.Bone width="60%" height={13} />
          <div className={styles.cardLines}>
            {[0, 1, 2, 3].map((line) => (
              <div key={line} className={styles.cardLine}>
                <Skeleton.Bone width={70 + ((index + line) % 3) * 20} />
                <Skeleton.Bone width={46} />
              </div>
            ))}
          </div>
          <div className={styles.cardFoot}>
            <Skeleton.Bone width={50} />
            <Skeleton.Bone shape="box" width={90} height={22} />
          </div>
        </div>
      ))}
    </div>
  );
}

const DAY_GROUPS = [5, 3];
const ENTRY_WIDTHS = [210, 260, 180, 240, 200];

/** Change history grouped by day: a day line, then one row per change. */
export function HistoryFeedSkeleton() {
  return (
    <div className={styles.feed}>
      {DAY_GROUPS.map((rows, group) => (
        <div key={group} className={styles.feedGroup}>
          <div className={styles.feedDay}>
            <Skeleton.Bone width={60} height={12} />
            <Skeleton.Bone width={80} height={12} />
            <span className={styles.feedRule} />
            <Skeleton.Bone width={60} height={12} />
          </div>
          {Array.from({ length: rows }, (_, row) => (
            <div key={row} className={styles.feedRow}>
              <Skeleton.Bone width={38} height={12} />
              <Skeleton.Bone shape="box" width={18} height={18} />
              <Skeleton.Bone
                width={ENTRY_WIDTHS[(group + row) % ENTRY_WIDTHS.length]}
                height={13}
              />
              <span className={styles.spacer} />
              <Skeleton.Bone shape="circle" width={18} height={18} />
              <Skeleton.Bone width={34} height={12} />
              <Skeleton.Bone width={90} height={12} className={styles.feedAction} />
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
