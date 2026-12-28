import type { PluginContext } from '@genara-io/plugin-sdk';
import { PYTHON } from '@genara-io/plugin-sdk/declaration';
import { sortByCreation } from './call-plan.js';

/** The method that sends each event, by its id, as the plugin of its broker writes it. Named over all events of the project, so a connection renames none. */
export function nameSendMethods(spec: Pick<PluginContext['specData'], 'events'>): Map<string, string> {
  const taken = new Set<string>();
  return new Map(sortByCreation(spec.events).map(([id, { name }]) => [id, PYTHON.uniqueName(PYTHON.functionName(`send ${name}`), taken)]));
}
