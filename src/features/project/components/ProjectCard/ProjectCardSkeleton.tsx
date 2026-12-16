import styles from "./ProjectCardSkeleton.module.scss";

export default function ProjectCardSkeleton() {
  return (
    <div className={styles.skeletonCard}>
      <div className={styles.skeletonHeader}>
        <div className={styles.skeletonIcon} />
        <div className={styles.skeletonIdentity}>
          <div className={styles.skeletonTitle} />
          <div className={styles.skeletonSlug} />
        </div>
      </div>
      <div className={styles.skeletonDesc}>
        <div className={styles.skeletonDescLine} />
        <div className={styles.skeletonDescLine} />
      </div>
      <div className={styles.skeletonTags}>
        <div className={styles.skeletonTag} style={{ width: 82 }} />
        <div className={styles.skeletonTag} style={{ width: 56 }} />
        <div className={styles.skeletonTag} style={{ width: 70 }} />
      </div>
      <div className={styles.skeletonFooter}>
        <div className={styles.skeletonFooterItem} />
        <div className={styles.skeletonFooterItem} style={{ width: 84 }} />
      </div>
    </div>
  );
}
