import type { PluginContext } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';

/** The elements of a kind, the oldest first: where a name repeats, the newcomer takes the number and no other one is renamed. */
export function sortByCreation<T extends { createdAt?: Date | string }>(elements: Record<string, T> | undefined): [string, T][] {
  const readTime = ({ createdAt }: T): number => (createdAt === undefined ? 0 : new Date(createdAt).getTime());
  return Object.entries(elements ?? {}).sort(([leftId, left], [rightId, right]) => readTime(left) - readTime(right) || (leftId < rightId ? -1 : 1));
}

/** The method of the client that sends each event, by its id. Named over all events of the project, so a connection renames none. */
export function nameEventMethods(spec: Pick<PluginContext['specData'], 'events'>): Map<string, string> {
  const taken = new Set<string>();
  return new Map(sortByCreation(spec.events).map(([id, { name }]) => [id, TYPESCRIPT.uniqueName(TYPESCRIPT.methodName(`send ${name}`), taken)]));
}
