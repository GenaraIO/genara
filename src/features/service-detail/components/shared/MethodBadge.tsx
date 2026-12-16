"use client";

import { methodBadgeClassName } from "@/utils/methodBadge";
import shared from "./shared.module.scss";

export default function MethodBadge({ method }: { method: string }) {
  return (
    <span className={`${shared.methodBadge} ${shared[methodBadgeClassName(method)] ?? ""} ${shared.methodCell}`}>
      {method}
    </span>
  );
}
