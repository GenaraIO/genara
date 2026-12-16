"use client";

import type { ReactNode } from "react";
import shared from "./shared.module.scss";

export default function EmptyTab({
  icon,
  title,
  text,
  example,
  children,
}: {
  icon: ReactNode;
  title: string;
  text: string;
  example: string;
  children: ReactNode;
}) {
  return (
    <div className={shared.emptyTab}>
      <div className={shared.emptyTabInner}>
        <span className={shared.emptyIcon}>{icon}</span>
        <span className={shared.emptyCopy}>
          <span className={shared.emptyTitle}>{title}</span>
          <span className={shared.emptyText}>{text}</span>
        </span>
        <span className={shared.example}>{example}</span>
        <span className={shared.emptyActions}>{children}</span>
      </div>
    </div>
  );
}
