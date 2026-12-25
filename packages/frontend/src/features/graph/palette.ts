import type { ElementRefRequest, ElementTypeName, FlowPalette, PaletteEntry } from "@core/schemas/flow";

/** Where the palette lists each kind. */
export const PALETTE_KEY = {
  endpoint: "endpoints",
  function: "functions",
  event: "events",
  cronJob: "cronJobs",
  database: "databases",
  externalTool: "tools",
  actor: "actors",
} as const satisfies Record<ElementTypeName, keyof Omit<FlowPalette, "services">>;

export function paletteLookup(palette: FlowPalette): (ref: Pick<ElementRefRequest, "type" | "id">) => PaletteEntry | undefined {
  const maps = Object.fromEntries(
    Object.entries(PALETTE_KEY).map(([type, key]) => [type, new Map(palette[key].map((entry) => [entry.id, entry]))]),
  ) as Record<ElementTypeName, Map<string, PaletteEntry>>;
  return (ref) => maps[ref.type].get(ref.id);
}
