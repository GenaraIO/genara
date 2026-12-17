import type { CollectionField } from '@genara-io/model';

export type EnumValue = string | number;
export type EnumDefinition = { name: string; kind: 'string' | 'number'; members: { name: string; value: EnumValue }[] };
export type Enums = Record<string, EnumDefinition>;
// The pinned library predates collection enums: these two keys are what a field carries once it references one.
export type EnumCollectionField = CollectionField & { enumId?: string; enumValues?: EnumValue[] };

/** The values an enum field allows: the enumValues subset or all members, in member order; undefined if the field names no known enum. */
export function listAllowedValues(field: CollectionField, enums: Enums): EnumValue[] | undefined {
  const { enumId, enumValues } = field as EnumCollectionField;
  const definition = enumId === undefined ? undefined : enums[enumId];
  if (!definition) return undefined;
  const members = enumValues === undefined ? definition.members : definition.members.filter((member) => enumValues.includes(member.value));
  return members.map((member) => member.value);
}
