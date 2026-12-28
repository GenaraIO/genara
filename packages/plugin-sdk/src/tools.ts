import type { ProjectSpecification } from '@genara-io/model';
import { listSpecElements } from './elements.js';

/** One external tool of the spec, as a plugin that applies to it sees it. */
export type ToolRef = { id: string; name: string; description?: string };

/** The external tools a plugin applies to, by name. */
export function selectTools(specData: ProjectSpecification, pluginId: string): ToolRef[] {
  const chosen = new Set(listSpecElements(specData, pluginId, 'externalTool'));
  return Object.values(specData.externalTools ?? {})
    .filter((tool): tool is typeof tool & { id: string } => tool.id !== undefined && chosen.has(tool.id))
    .map((tool) => ({ id: tool.id, name: tool.name, ...(tool.description ? { description: tool.description } : {}) }))
    .sort((left, right) => left.name.localeCompare(right.name));
}
