import { fieldPaths, type CollectionField, type Table } from '@genara-io/sdk-spec';

export const hasCollectionReference = (fields: CollectionField[], id: string): boolean =>
  [...fieldPaths(fields).values()].some((field) => field.reference?.kind === 'collection' && field.reference.targetId === id);

// A copy of the fields with the references to the given collections taken off; a field stays as a plain value.
export function dropCollectionReferences(fields: CollectionField[], ids: ReadonlySet<string>): CollectionField[] {
  const copy = structuredClone(fields);
  const stack = [...copy];
  while (stack.length > 0) {
    const field = stack.pop()!;
    if (field.reference?.kind === 'collection' && ids.has(field.reference.targetId)) delete field.reference;
    stack.push(...(field.fields ?? []));
  }
  return copy;
}

export const hasTableReference = (foreignKeys: Table['foreignKeys'], ids: ReadonlySet<string>): boolean => foreignKeys.some((foreignKey) => ids.has(foreignKey.targetTableId));
