"use client";

import type { ReactNode } from "react";
import { AlertTriangle } from "lucide-react";
import styles from "./ImpactNotice.module.scss";

interface ImpactNoticeRootProps {
  title: string;
  tone?: "warning" | "danger";
  children: ReactNode;
}

const ImpactNoticeRoot = ({ title, tone = "warning", children }: ImpactNoticeRootProps) => (
  <div className={`${styles.notice} ${styles[tone]}`}>
    <p className={styles.title}>
      <AlertTriangle size={14} />
      {title}
    </p>
    <ul className={styles.list}>{children}</ul>
  </div>
);

const ImpactNoticeItem = ({ title, children }: { title: ReactNode; children?: ReactNode }) => (
  <li className={styles.item}>
    <strong className={styles.itemTitle}>{title}</strong>
    {children && <span className={styles.itemDetail}>{children}</span>}
  </li>
);

ImpactNoticeRoot.displayName = "ImpactNotice.Root";
ImpactNoticeItem.displayName = "ImpactNotice.Item";

const ImpactNotice = Object.assign(ImpactNoticeRoot, { Item: ImpactNoticeItem });

export default ImpactNotice;
