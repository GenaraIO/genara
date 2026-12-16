import type { ProjectSpecification } from '@genara-io/sdk-spec';

/** One external tool of the spec, as a plugin installed on it sees it. */
export type ToolRef = { id: string; name: string; description?: string };

/** The external tools one installation is installed on, by name. Without a choice it has none. */
export function selectTools(specData: ProjectSpecification, pluginId: string): ToolRef[] {
  const chosen = new Set((specData.plugins ?? []).find((entry) => entry.id === pluginId && entry.enabled)?.toolIds ?? []);
  return Object.values(specData.externalTools ?? {})
    .filter((tool): tool is typeof tool & { id: string } => tool.id !== undefined && chosen.has(tool.id))
    .map((tool) => ({ id: tool.id, name: tool.name, ...(tool.description ? { description: tool.description } : {}) }))
    .sort((left, right) => left.name.localeCompare(right.name));
}
