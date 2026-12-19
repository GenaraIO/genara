"use client";

import type { CSSProperties, ReactNode } from "react";
import { useT } from "@/i18n";
import styles from "./Skeleton.module.scss";

interface SkeletonRootProps {
  children: ReactNode;
  /** What is loading, read out once instead of every bone. */
  label?: string;
  className?: string;
}

interface SkeletonBoneProps {
  width?: number | string;
  height?: number | string;
  shape?: "line" | "box" | "circle" | "pill";
  className?: string;
}

const SkeletonRoot = ({ children, label, className = "" }: SkeletonRootProps) => {
  const t = useT("ui");
  return (
    <div
      className={`${styles.root} ${className}`.trim()}
      role="status"
      aria-live="polite"
      aria-busy="true"
      aria-label={label ?? t("loading")}>
      {children}
    </div>
  );
};
SkeletonRoot.displayName = "Skeleton.Root";

const SkeletonBone = ({
  width,
  height = 12,
  shape = "line",
  className = "",
}: SkeletonBoneProps) => {
  const style: CSSProperties = { width, height };
  return (
    <span
      className={`${styles.bone} ${styles[shape]} ${className}`.trim()}
      style={style}
      aria-hidden="true"
    />
  );
};
SkeletonBone.displayName = "Skeleton.Bone";

const Skeleton = Object.assign(SkeletonRoot, {
  Root: SkeletonRoot,
  Bone: SkeletonBone,
});

export default Skeleton;
