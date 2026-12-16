"use client";

import { Tabs } from "@/components/ui";
import { useT } from "@/i18n";

export type CategoryChip = { id: string; label: string; count: number };

interface CategoryChipsProps {
  chips: CategoryChip[];
  active: string;
  onChange: (id: string) => void;
}

export default function CategoryChips({ chips, active, onChange }: CategoryChipsProps) {
  const t = useT("plugin");
  return (
    <Tabs value={active} onValueChange={onChange}>
      <Tabs.List label={t("chips.filter")} size="sm">
        {chips.map((chip) => (
          <Tabs.Tab key={chip.id} value={chip.id}>
            {chip.label}
            <Tabs.Count>{chip.count}</Tabs.Count>
          </Tabs.Tab>
        ))}
      </Tabs.List>
    </Tabs>
  );
}
