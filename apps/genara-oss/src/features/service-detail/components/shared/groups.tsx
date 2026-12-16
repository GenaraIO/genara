"use client";

import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { useT } from "@/i18n";
import shared from "./shared.module.scss";

export function useCollapsedGroups(names: string[]) {
  const t = useT("common");
  const [closed, setClosed] = useState<Record<string, boolean>>({});
  const anyClosed = names.some((name) => closed[name]);
  return {
    isOpen: (name: string) => !closed[name],
    toggle: (name: string) => setClosed((current) => ({ ...current, [name]: !current[name] })),
    toggleAll: () =>
      setClosed(anyClosed ? {} : Object.fromEntries(names.map((name) => [name, true]))),
    anyClosed,
    toggleAllLabel: anyClosed ? t("expandAll") : t("collapseAll"),
  };
}

export function GroupChevron({ open }: { open: boolean }) {
  return (
    <ChevronRight
      size={12}
      strokeWidth={2.2}
      className={`${shared.groupChevron} ${open ? shared.groupChevronOpen : ""}`}
      aria-hidden
    />
  );
}
