import { z } from "zod";
import {
  fieldNamePattern,
  idPattern,
} from "./helpers/regex-validation-patterns";
import {
  descriptionType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types";

export const RELATION_CARDINALITIES = [
  "one-to-one",
  "one-to-many",
  "many-to-many",
] as const;

// Prisma's referential actions minus SetDefault, which needs a database default the spec cannot express.
export const RELATION_ON_DELETE = [
  "Cascade",
  "Restrict",
  "NoAction",
  "SetNull",
] as const;

const dataTypeIdType = z
  .string()
  .min(1, "Data type ID is required")
  .max(100, "Data type ID must be less than 100 characters")
  .trim()
  .regex(idPattern, "Invalid data type ID format");

/** One side of a relation: the data type and the name of its navigation field to the other side. */
export const RelationEndSchema: z.ZodObject<{
  dataTypeId: z.ZodString;
  fieldName: z.ZodString;
  optional: z.ZodOptional<z.ZodBoolean>;
}> = z.object({
  dataTypeId: dataTypeIdType,
  fieldName: z
    .string()
    .min(1, "Field name is required")
    .max(100, "Field name must be less than 100 characters")
    .trim()
    .regex(fieldNamePattern, "Field name contains invalid characters"),
  optional: z.boolean().optional(),
});

/**
 * A relation of one service's ER diagram. `one-to-many` reads from → to: one `from`, many `to`, and
 * the foreign key lives on `to` (also for `one-to-one`). No foreign-key field is stored — generators
 * derive it. Absent `onDelete` leaves the generator's own default in place.
 */
export const RelationSchema: z.ZodObject<{
  id: z.ZodOptional<z.ZodString>;
  projectId: z.ZodOptional<z.ZodString>;
  createdAt: TimestampType;
  updatedAt: TimestampType;
  serviceId: z.ZodString;
  description: z.ZodOptional<z.ZodString>;
  from: typeof RelationEndSchema;
  to: typeof RelationEndSchema;
  cardinality: z.ZodEnum<{
    "one-to-one": "one-to-one";
    "one-to-many": "one-to-many";
    "many-to-many": "many-to-many";
  }>;
  onDelete: z.ZodOptional<
    z.ZodEnum<{
      Cascade: "Cascade";
      Restrict: "Restrict";
      NoAction: "NoAction";
      SetNull: "SetNull";
    }>
  >;
}> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  serviceId: z
    .string()
    .min(1, "Service ID is required")
    .max(100, "Service ID must be less than 100 characters")
    .trim()
    .regex(idPattern, "Invalid service ID format"),
  description: descriptionType,
  from: RelationEndSchema,
  to: RelationEndSchema,
  cardinality: z.enum(RELATION_CARDINALITIES),
  onDelete: z.enum(RELATION_ON_DELETE).optional(),
});

export type RelationEnd = z.infer<typeof RelationEndSchema>;
export type Relation = z.infer<typeof RelationSchema>;

type SpecView = {
  services: Record<string, unknown>;
  dataTypes: Record<string, { isPredefined?: boolean }>;
  fields: Record<string, { parentDataTypeId: string; name: string }>;
};

/** Cross-reference problems of one relation against the specification, as [path, message] pairs. */
export function relationIssues(
  relation: Relation,
  spec: SpecView,
): [string[], string][] {
  const issues: [string[], string][] = [];
  if (!(relation.serviceId in spec.services))
    issues.push([
      ["serviceId"],
      "Relation names a service that does not exist",
    ]);

  for (const side of ["from", "to"] as const) {
    const end = relation[side];
    const dataType = spec.dataTypes[end.dataTypeId];
    if (!dataType) {
      issues.push([
        [side, "dataTypeId"],
        "Relation names a data type that does not exist",
      ]);
    } else if (dataType.isPredefined) {
      issues.push([
        [side, "dataTypeId"],
        "A predefined data type cannot take part in a relation",
      ]);
    }
    const taken = Object.values(spec.fields).some(
      (field) =>
        field.parentDataTypeId === end.dataTypeId &&
        field.name === end.fieldName,
    );
    if (taken)
      issues.push([
        [side, "fieldName"],
        "The data type already has a field with this name",
      ]);
  }

  if (
    relation.from.dataTypeId === relation.to.dataTypeId &&
    relation.from.fieldName === relation.to.fieldName
  ) {
    issues.push([
      ["to", "fieldName"],
      "Both ends of a self-relation need different field names",
    ]);
  }
  if (relation.onDelete === "SetNull" && !relation.to.optional) {
    issues.push([
      ["onDelete"],
      "SetNull needs an optional foreign key: mark the `to` end optional",
    ]);
  }
  if (
    relation.cardinality === "many-to-many" &&
    relation.onDelete !== undefined
  ) {
    issues.push([
      ["onDelete"],
      "A many-to-many relation has no foreign key to delete through",
    ]);
  }
  return issues;
}
