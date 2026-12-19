"use client";

import { Skeleton } from "@/components/ui";
import { useT } from "@/i18n";
import styles from "./PluginSkeleton.module.scss";

const CHIP_WIDTHS = [48, 96, 84, 110, 72];
const CARDS = 8;

function PluginCards() {
  return (
    <>
      <div className={styles.chips}>
        {CHIP_WIDTHS.map((width, index) => (
          <Skeleton.Bone key={index} shape="pill" width={width} height={28} />
        ))}
      </div>
      <div className={styles.grid}>
        {Array.from({ length: CARDS }, (_, index) => (
          <div key={index} className={styles.card}>
            <div className={styles.cardHead}>
              <Skeleton.Bone shape="box" width={36} height={36} />
              <div className={styles.stack}>
                <Skeleton.Bone width={100 + (index % 3) * 20} height={15} />
                <Skeleton.Bone width={60} height={11} />
              </div>
            </div>
            <Skeleton.Bone height={12} />
            <Skeleton.Bone width="75%" height={12} />
            <div className={styles.meta}>
              <Skeleton.Bone width={70} height={11} />
              <Skeleton.Bone width={54} height={11} />
            </div>
          </div>
        ))}
      </div>
    </>
  );
}

/** The catalog's category chips and plugin cards while the catalog loads. */
export function PluginGridSkeleton() {
  const t = useT("plugin");
  return (
    <Skeleton label={t("ws.loading")} className={styles.body}>
      <PluginCards />
    </Skeleton>
  );
}

/** The whole Plugins page: title and search, the three views, then the catalog. */
export function PluginPageSkeleton() {
  const t = useT("plugin");
  return (
    <Skeleton label={t("ws.loading")} className={styles.page}>
      <div className={styles.header}>
        <div className={styles.stack}>
          <Skeleton.Bone width={120} height={26} />
          <Skeleton.Bone width={220} height={13} />
        </div>
        <Skeleton.Bone shape="box" width={280} height={36} className={styles.search} />
      </div>
      <div className={styles.tabs}>
        <Skeleton.Bone width={90} height={16} />
        <Skeleton.Bone width={80} height={16} />
        <Skeleton.Bone width={110} height={16} />
      </div>
      <div className={styles.body}>
        <PluginCards />
      </div>
    </Skeleton>
  );
}
