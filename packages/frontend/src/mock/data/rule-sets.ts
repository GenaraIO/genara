import type { RuleSetResponse } from "@core/schemas/rule-set";

export type MockRuleSet = Omit<RuleSetResponse, "usedBy">;

/** A seeded set plus the fields (data type id + field name) that follow it. */
export type MockRuleSetSeed = MockRuleSet & { links: { dataTypeId: string; fieldName: string }[] };

const PROJECT_ID = "0b6f2a3e-4c5d-4e6f-8a7b-000000000001";
const SEEDED_AT = "2025-01-20T10:00:00Z";

export const MOCK_RULE_SETS: Record<string, MockRuleSetSeed[]> = {
  "e-commerce-backend": [
    {
      id: "mock-rs-001",
      projectId: PROJECT_ID,
      name: "Email address",
      fieldType: "string",
      description: "A mailbox a user can receive mail at",
      constraints: { format: "email", maxLength: 254 },
      suggestFor: ["email", "*email"],
      links: [{ dataTypeId: "mock-dt-001", fieldName: "email" }],
      createdAt: SEEDED_AT,
      updatedAt: SEEDED_AT,
    },
    {
      id: "mock-rs-002",
      projectId: PROJECT_ID,
      name: "Price",
      fieldType: "number",
      description: "An amount in cents, never negative",
      constraints: { minimum: 0, multipleOf: 1 },
      suggestFor: ["price", "total", "amount"],
      links: [
        { dataTypeId: "mock-dt-002", fieldName: "price" },
        { dataTypeId: "mock-dt-003", fieldName: "total" },
      ],
      createdAt: SEEDED_AT,
      updatedAt: SEEDED_AT,
    },
    {
      id: "mock-rs-003",
      projectId: PROJECT_ID,
      name: "Identifier",
      fieldType: "string",
      description: "A UUID that points at another record",
      constraints: { format: "uuid" },
      suggestFor: ["*id"],
      links: [
        { dataTypeId: "mock-dt-003", fieldName: "userId" },
        { dataTypeId: "mock-dt-012", fieldName: "organizationId" },
      ],
      createdAt: SEEDED_AT,
      updatedAt: SEEDED_AT,
    },
    {
      id: "mock-rs-004",
      projectId: PROJECT_ID,
      name: "Username",
      fieldType: "string",
      description: "Lowercase handle: letters, numbers and _",
      // The pattern allows lowercase letters, digits and underscores only.
      constraints: { minLength: 3, maxLength: 30, pattern: "^[a-z0-9_]+$" },
      suggestFor: ["username", "handle", "login"],
      links: [],
      createdAt: SEEDED_AT,
      updatedAt: SEEDED_AT,
    },
  ],
};
