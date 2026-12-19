import React from "react";
import styles from "./Separator.module.scss";

interface SeparatorProps {
  className?: string;
  orientation?: "horizontal" | "vertical";
}

export default function Separator({ className, orientation = "horizontal" }: SeparatorProps) {
  return <div className={`${styles.separator} ${styles[orientation]} ${className || ""}`} />;
}
