import type { FacetFilter } from "../../facets";
import { LanguageMark, PluginMark } from "../PluginIcon/PluginIcon";

/** A language's logo, or the mark of the framework or library plugin. */
export default function FacetMark({ filter, size = 13 }: { filter: FacetFilter; size?: number }) {
  return filter.key === "lang" ? (
    <LanguageMark language={filter.id} size={size} />
  ) : (
    <PluginMark pluginId={filter.id} size={size} />
  );
}
