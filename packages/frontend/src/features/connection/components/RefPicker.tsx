"use client";

import { Select } from "@/components/ui";
import { useT } from "@/i18n";
import type { ElementTypeName, FlowPalette, PaletteEntry } from "@core/schemas/flow";
import { PALETTE_KEY } from "@/features/flow/canvas";

export type PickedRef = { type: ElementTypeName; id: string };

const ALL_KINDS: ElementTypeName[] = ["endpoint", "function", "event", "cronJob", "database", "externalTool", "actor"];

// Endpoints and functions are grouped by their service.
const toOptions = (entries: PaletteEntry[], grouped: boolean) =>
  [...entries]
    .sort((a, b) => (grouped ? (a.detail ?? "").localeCompare(b.detail ?? "") : 0) || a.label.localeCompare(b.label))
    .map((entry) => ({ label: entry.label, value: entry.id, ...(grouped && entry.detail ? { group: entry.detail } : {}) }));

type Props = {
  label: string;
  palette: FlowPalette;
  value: PickedRef;
  onChange: (value: PickedRef) => void;
  kinds?: readonly ElementTypeName[];
};

/** Picks one element of the project: its kind, then which one. */
export default function RefPicker({ label, palette, value, onChange, kinds = ALL_KINDS }: Props) {
  const t = useT("connection");
  const entries = palette[PALETTE_KEY[value.type]];
  const grouped = value.type === "endpoint" || value.type === "function";
  return (
    <fieldset style={{ border: "none", display: "grid", gap: 8, gridTemplateColumns: "160px 1fr", margin: 0, padding: 0 }}>
      <Select.Root label={label}>
        <Select.Input
          ariaLabel={t("picker.kind", { label })}
          value={value.type}
          onValueChange={(type) => onChange({ type: type as ElementTypeName, id: "" })}
          options={kinds.map((kind) => ({ value: kind, label: t(`kind.${kind}`) }))}
        />
      </Select.Root>
      <Select.Root label={"\u00a0"}>
        <Select.Input
          ariaLabel={t("picker.element", { label })}
          value={value.id}
          placeholder={entries.length === 0 ? t("picker.none") : t("picker.select")}
          onValueChange={(id) => onChange({ type: value.type, id })}
          options={toOptions(entries, grouped)}>
          <Select.Search placeholder={t("picker.search")} />
          <Select.Options emptyText={t("picker.noMatch")} />
        </Select.Input>
      </Select.Root>
    </fieldset>
  );
}
