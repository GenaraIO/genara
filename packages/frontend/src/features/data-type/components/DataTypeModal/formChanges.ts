import type { DeclarationStyleRef } from "./dataTypePreview";
import type { Field } from "./types";

type FormField = Omit<Field, "id">;
export type FormValues = { name: string; description: string; declaration: DeclarationStyleRef | null; fields: FormField[] };

// A field without the row id, so two rows compare by what they say.
const describeField = (field: FormField) =>
  JSON.stringify([
    field.name,
    field.type,
    field.isRequired,
    field.isNullable === true,
    field.isArray,
    field.description ?? "",
    field.typePlugin ?? "",
    field.constraints ?? null,
    field.enumId ?? "",
    field.enumValues ?? null,
    field.ruleSetId ?? "",
  ]);

const hasSameFields = (a: FormField[], b: FormField[]) =>
  a.length === b.length && a.every((field, index) => describeField(field) === describeField(b[index]!));

/** Whether the person changed the form since it opened. */
export function hasFormChanges(start: FormValues, current: FormValues): boolean {
  if (current.name !== start.name || current.description !== start.description) return true;
  if (current.declaration && JSON.stringify(current.declaration) !== JSON.stringify(start.declaration)) return true;
  return !hasSameFields(current.fields, start.fields);
}
