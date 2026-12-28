import { architectures } from '../../modeling/enum-values';
import { readProjectGraph } from '../../spec/export';
import { buildActorIdentity } from '../../modeling/views';
import { ok, type ApiResponse } from './respond';
import type { ProjectRow } from './support';

const pickSet = <T extends Record<string, unknown>>(row: T): Partial<T> => Object.fromEntries(Object.entries(row).filter(([, value]) => value !== null)) as Partial<T>;

/** Everything a render reads, one list per kind, as the project service of the platform answers it. */
export async function readGraphAnswer(project: ProjectRow): Promise<ApiResponse> {
  // The slug is no part of the project service: who shows an address joins it from where names live.
  const { slug: _slug, ...graph } = await readProjectGraph(project.id);
  // A masked variable, a secret and a file have no value to show, whatever a column holds.
  const open = new Set(graph.variables.filter((row) => row.kind === 'plaintext' && !row.masked).map((row) => row.id));
  return ok({
    ...graph,
    architecture: architectures.toValue(project.architecture),
    tags: project.project_tag.map((entry) => entry.tag),
    variables: graph.variables.map((row) => (open.has(row.id) ? row : { ...row, value: null })),
    variableServiceAssociations: graph.variableServiceAssociations.map((row) => (open.has(row.variableId) ? row : { ...row, overrideValue: null })),
    connections: graph.connections.map(({ from, to, access, ...row }) => ({ ...row, from: pickSet(from), to: pickSet(to), ...pickSet({ access }) })),
    actors: graph.actors.map(({ identityKind, role, ...row }) => ({ ...row, identity: buildActorIdentity({ identity: identityKind, role }) })),
  });
}
