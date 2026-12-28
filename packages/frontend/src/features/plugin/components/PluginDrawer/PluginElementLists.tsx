import { storesKind } from "@genara-io/plugin-sdk/element-rules";
import { useT } from "@/i18n";
import { LISTED_TYPES, appliesToType, listTakenElements, listUnreachable, type ListedElement, type ListedElements, type ListedType } from "../../elements";
import { findExternalTool, findJobRuntime } from "../../presentation";
import type { Plugin, PluginElement, PluginManifest } from "../../types";
import PluginElementList from "../PluginElementList/PluginElementList";

interface Props {
  plugin: Plugin;
  catalog: Plugin[];
  elements: ListedElements;
  selected: PluginElement[];
  stored: PluginElement[];
  disabled: boolean;
  onChange: (type: ListedType, ids: string[]) => void;
}

const readDescription = (manifest: PluginManifest, type: ListedType): string | undefined => {
  if (type === "cronJob") return findJobRuntime(manifest)?.description;
  return type === "externalTool" ? findExternalTool(manifest)?.description : undefined;
};

const pickIds = (elements: PluginElement[], type: ListedType): string[] => elements.filter((element) => element.type === type).map(({ id }) => id);

/** One list for every type of element the plugin can be put on. */
export default function PluginElementLists({ plugin, catalog, elements, selected, stored, disabled, onChange }: Props) {
  const { manifest } = plugin;
  const t = useT("plugin");
  const blocked = new Map([
    ...[...listUnreachable(manifest, elements.service, catalog)].map(([key, framework]) => [key, t("elements.needs", { plugin: framework })] as const),
    ...[...listTakenElements(manifest, catalog)].map(([key, holder]) => [key, t("elements.taken", { plugin: holder })] as const),
  ]);
  // A database of a kind the plugin cannot store is no choice.
  const listRows = (type: ListedType): ListedElement[] => (type === "database" ? elements.database.filter(({ kind }) => kind === undefined || storesKind(manifest, kind)) : elements[type]);

  return LISTED_TYPES.filter((type) => appliesToType(manifest, type)).map((type) => {
    const rows = listRows(type);
    return (
      <PluginElementList
        key={type}
        type={type}
        elements={rows}
        selected={pickIds(selected, type)}
        storedSelection={pickIds(stored, type)}
        blocked={new Map(rows.flatMap(({ id }) => (blocked.has(`${type}:${id}`) ? [[id, blocked.get(`${type}:${id}`)!] as const] : [])))}
        description={readDescription(manifest, type)}
        disabled={disabled}
        onChange={(ids) => onChange(type, ids)}
      />
    );
  });
}
