"use client";

import { Tabs } from "@/components/ui";
import { useT } from "@/i18n";

export type PluginFilter = { id: string; label: string; count?: number };

interface PluginFilterTabsProps {
  filters: PluginFilter[];
  active: string;
  onChange: (id: string) => void;
}

export default function PluginFilterTabs({ filters, active, onChange }: PluginFilterTabsProps) {
  const t = useT("plugin");
  return (
    <Tabs value={active} onValueChange={onChange}>
      <Tabs.List label={t("tabs.filter")}>
        {filters.map((filter) => (
          <Tabs.Tab key={filter.id} value={filter.id}>
            {filter.label}
            {filter.count !== undefined && <Tabs.Count>{filter.count}</Tabs.Count>}
          </Tabs.Tab>
        ))}
      </Tabs.List>
    </Tabs>
  );
}
