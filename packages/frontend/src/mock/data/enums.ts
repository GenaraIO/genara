import type { EnumResponse } from "@core/schemas/enum";

const SEEDED_AT = "2025-01-20T10:00:00Z";

export const MOCK_ENUMS: Record<string, EnumResponse[]> = {
  "e-commerce-backend": [
    {
      id: "mock-enum-001",
      name: "OrderStatus",
      description: "Where an order is in its life",
      kind: "string",
      members: [
        { name: "Pending", value: "pending" },
        { name: "Paid", value: "paid" },
        { name: "Shipped", value: "shipped" },
        { name: "Cancelled", value: "cancelled" },
      ],
      createdAt: SEEDED_AT,
      updatedAt: SEEDED_AT,
    },
    {
      id: "mock-enum-002",
      name: "Priority",
      description: null,
      kind: "number",
      members: [
        { name: "Low", value: 1 },
        { name: "Normal", value: 2 },
        { name: "High", value: 3 },
      ],
      createdAt: SEEDED_AT,
      updatedAt: SEEDED_AT,
    },
  ],
};
