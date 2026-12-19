import type { TableResponse } from "@core/schemas/table";

const at = "2026-11-01T09:00:00Z";
const table = (id: string, name: string, description: string, rest: Pick<TableResponse, "columns" | "foreignKeys"> & { indexes?: TableResponse["indexes"] }): TableResponse => ({
  id,
  databaseId: "mock-db-001",
  name,
  description,
  indexes: [],
  createdAt: at,
  updatedAt: at,
  ...rest,
});

export const MOCK_TABLES: Record<string, TableResponse[]> = {
  "e-commerce-backend": [
    table("mock-tbl-001", "user", "A customer account.", {
      columns: [
        { id: "mock-col-001", name: "id", type: "uuid", primaryKey: true },
        { id: "mock-col-002", name: "email", type: "text" },
        { id: "mock-col-003", name: "name", type: "text", nullable: true },
        { id: "mock-col-004", name: "created_at", type: "timestamptz", default: "now()" },
      ],
      foreignKeys: [],
      indexes: [{ name: "user_email_key", unique: true, columns: [{ columnId: "mock-col-002" }] }],
    }),
    table("mock-tbl-002", "order", "A placed order of one customer.", {
      columns: [
        { id: "mock-col-005", name: "id", type: "uuid", primaryKey: true },
        { id: "mock-col-006", name: "user_id", type: "uuid" },
        { id: "mock-col-007", name: "total", type: "decimal" },
        { id: "mock-col-008", name: "status", type: "text", default: "'pending'" },
        { id: "mock-col-009", name: "created_at", type: "timestamptz", default: "now()" },
      ],
      foreignKeys: [{ columnIds: ["mock-col-006"], targetTableId: "mock-tbl-001", targetColumnIds: ["mock-col-001"] }],
      indexes: [{ name: "order_user_id_idx", unique: false, columns: [{ columnId: "mock-col-006" }] }],
    }),
    table("mock-tbl-003", "user_address", "Delivery addresses, removed with their user.", {
      columns: [
        { id: "mock-col-010", name: "user_id", type: "uuid", primaryKey: true },
        { id: "mock-col-011", name: "line", type: "text", primaryKey: true },
        { id: "mock-col-012", name: "city", type: "text" },
      ],
      foreignKeys: [{ columnIds: ["mock-col-010"], targetTableId: "mock-tbl-001", targetColumnIds: ["mock-col-001"], onDelete: "Cascade" }],
    }),
  ],
};
