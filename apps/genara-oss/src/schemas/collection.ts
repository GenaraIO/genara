import { z } from "zod";

export const BSON_TYPES = ["string", "number", "decimal", "boolean", "date", "objectId", "uuid", "binary", "object", "array", "map"] as const;
export const INDEX_KINDS = ["normal", "unique", "ttl", "text"] as const;

export type BsonType = (typeof BSON_TYPES)[number];
export type IndexKind = (typeof INDEX_KINDS)[number];

// A MongoDB field name: a letter or underscore first, then letters, digits, underscores; no "$" and no "." anywhere.
export const FIELD_NAME_PATTERN = /^[A-Za-z_][A-Za-z0-9_]{0,63}$/;
// A collection name: a lower-case letter first, then letters, digits and underscores, 64 characters at most.
export const COLLECTION_NAME_PATTERN = /^[a-z][A-Za-z0-9_]{0,63}$/;

export type FieldReference = { kind: "collection" | "table"; targetId: string };

export type CollectionField = {
  name: string;
  type: BsonType;
  items?: BsonType;
  optional?: boolean;
  enum?: string[];
  enumId?: string;
  enumValues?: (string | number)[];
  default?: string;
  unique?: boolean;
  max?: number;
  reference?: FieldReference;
  fields?: CollectionField[];
};

export const collectionFieldSchema: z.ZodType<CollectionField> = z.lazy(() =>
  z.object({
    name: z.string().regex(FIELD_NAME_PATTERN),
    type: z.enum(BSON_TYPES),
    items: z.enum(BSON_TYPES).optional(),
    optional: z.boolean().optional(),
    enum: z.array(z.string()).optional(),
    enumId: z.string().optional(),
    enumValues: z.array(z.union([z.string(), z.number()])).optional(),
    default: z.string().optional(),
    unique: z.boolean().optional(),
    max: z.number().int().positive().optional(),
    reference: z.object({ kind: z.enum(["collection", "table"]), targetId: z.string() }).optional(),
    fields: z.array(collectionFieldSchema).optional(),
  }),
);

export const indexKeySchema = z.object({ field: z.string(), direction: z.union([z.literal(1), z.literal(-1)]) });

export const collectionIndexSchema = z.object({
  name: z.string(),
  keys: z.array(indexKeySchema).min(1),
  kind: z.enum(INDEX_KINDS),
  expireAfterSeconds: z.number().int().positive().optional(),
  partial: z.boolean().optional(),
});

export const collectionBodySchema = z.object({
  name: z.string().regex(COLLECTION_NAME_PATTERN),
  description: z.string().nullable().optional(),
  dataTypeId: z.string().nullable().optional(),
  timestamps: z.boolean(),
  fields: z.array(collectionFieldSchema),
  indexes: z.array(collectionIndexSchema),
});

export const createCollectionRequestSchema = collectionBodySchema.extend({ databaseId: z.string() });

export const collectionResponseSchema = collectionBodySchema.extend({
  id: z.string(),
  databaseId: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export type IndexKey = z.infer<typeof indexKeySchema>;
export type CollectionIndex = z.infer<typeof collectionIndexSchema>;
export type CollectionBody = z.infer<typeof collectionBodySchema>;
export type CreateCollectionRequest = z.infer<typeof createCollectionRequestSchema>;
export type CollectionResponse = z.infer<typeof collectionResponseSchema>;
