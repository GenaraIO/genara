import type { CollectionResponse } from "@core/schemas/collection";
import type { ResourceResponse } from "@core/schemas/resource";

const at = "2026-11-01T09:00:00Z";
const database = (id: string, name: string, description: string, extra: Partial<ResourceResponse> = {}): ResourceResponse => ({
  id,
  name,
  description,
  access: [],
  createdAt: at,
  updatedAt: at,
  ...extra,
});

export const MOCK_DATABASES: Record<string, ResourceResponse[]> = {
  "e-commerce-backend:databases": [
    database("mock-db-001", "shopdb", "Orders, payments and invoices."),
    database("mock-db-002", "catalogdb", "Products, reviews and carts of the storefront.", { kind: "collection", engine: "mongodb", validation: "strict" }),
    database("mock-db-003", "activitydb", "Feeds and notifications, not modelled yet.", { kind: "collection", engine: "mongodb", validation: "warn" }),
  ],
};

const collection = (id: string, name: string, rest: Omit<CollectionResponse, "id" | "name" | "databaseId" | "createdAt" | "updatedAt">): CollectionResponse => ({
  id,
  name,
  databaseId: "mock-db-002",
  createdAt: at,
  updatedAt: at,
  ...rest,
});

export const MOCK_COLLECTIONS: Record<string, CollectionResponse[]> = {
  "e-commerce-backend": [
    collection("mock-col-001", "products", {
      description: "One document per product, variants embedded.",
      dataTypeId: "mock-dt-002",
      timestamps: true,
      fields: [
        { name: "sku", type: "string", unique: true, max: 32 },
        { name: "name", type: "string", max: 120 },
        { name: "price", type: "decimal" },
        { name: "description", type: "string", optional: true },
        { name: "stockCount", type: "number", default: "0" },
        { name: "tags", type: "array", items: "string", optional: true },
        {
          name: "variants",
          type: "array",
          items: "object",
          max: 50,
          fields: [
            { name: "size", type: "string", enum: ["S", "M", "L", "XL"] },
            { name: "color", type: "string" },
            { name: "stock", type: "number" },
          ],
        },
        {
          name: "seo",
          type: "object",
          optional: true,
          fields: [
            { name: "title", type: "string", max: 70 },
            { name: "slug", type: "string" },
          ],
        },
      ],
      indexes: [
        { name: "tags_1", keys: [{ field: "tags", direction: 1 }], kind: "normal" },
        { name: "name_text", keys: [{ field: "name", direction: 1 }], kind: "text" },
      ],
    }),
    collection("mock-col-002", "reviews", {
      description: "Customer reviews; the product is referenced, not embedded.",
      timestamps: true,
      fields: [
        { name: "productId", type: "objectId", reference: { kind: "collection", targetId: "mock-col-001" } },
        { name: "userId", type: "uuid" },
        { name: "rating", type: "number" },
        { name: "body", type: "string", max: 2000, optional: true },
        { name: "helpfulVotes", type: "number", default: "0" },
      ],
      indexes: [],
    }),
    collection("mock-col-003", "carts", {
      description: "Open carts; they expire a week after the last change.",
      timestamps: true,
      fields: [
        { name: "userId", type: "uuid", unique: true },
        {
          name: "items",
          type: "array",
          items: "object",
          max: 100,
          fields: [
            { name: "productId", type: "objectId", reference: { kind: "collection", targetId: "mock-col-001" } },
            { name: "quantity", type: "number" },
            { name: "priceAtAdd", type: "decimal" },
          ],
        },
        { name: "expiresAt", type: "date" },
      ],
      indexes: [{ name: "expiresAt_1", keys: [{ field: "expiresAt", direction: 1 }], kind: "ttl", expireAfterSeconds: 604_800 }],
    }),
  ],
};
