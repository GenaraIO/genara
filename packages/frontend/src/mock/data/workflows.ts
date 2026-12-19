import type { WorkflowResponse } from "@core/schemas/workflow";

// Labels pre-resolved as project-service serves them: the mock has no events or processes of its own.
export const MOCK_WORKFLOWS: Record<string, WorkflowResponse[]> = {
  "e-commerce-backend": [
    {
      id: "mock-wf-001",
      name: "Checkout",
      description: "From a placed order to a confirmed payment and a reserved stock item",
      elements: [
        {
          id: "mock-wfe-001",
          type: "event",
          position: { x: 40, y: 200 },
          label: "OrderPlaced",
          eventType: "start",
        },
        {
          id: "mock-wfe-002",
          type: "endpoint",
          position: { x: 280, y: 120 },
          label: "POST /orders",
          detail: "user-service",
        },
        {
          id: "mock-wfe-003",
          type: "process",
          position: { x: 540, y: 120 },
          label: "Reserve Stock",
          detail: "user-service",
        },
        {
          id: "mock-wfe-004",
          type: "event",
          position: { x: 800, y: 120 },
          label: "PaymentConfirmed",
          eventType: "end",
        },
        {
          id: "mock-wfe-005",
          type: "actor",
          position: { x: 40, y: 340 },
          label: "Customer",
          detail: "Places the order in the storefront",
        },
        {
          id: "mock-wfe-006",
          type: "endpoint",
          position: { x: 540, y: 340 },
          label: "",
          refId: "mock-ep-deleted",
          missing: true,
        },
      ],
      connectors: [
        { id: "mock-wfc-001", originId: "mock-wfe-001", destinationId: "mock-wfe-002" },
        { id: "mock-wfc-002", originId: "mock-wfe-002", destinationId: "mock-wfe-003" },
        { id: "mock-wfc-003", originId: "mock-wfe-003", destinationId: "mock-wfe-004" },
        { id: "mock-wfc-004", originId: "mock-wfe-005", destinationId: "mock-wfe-002" },
        { id: "mock-wfc-005", originId: "mock-wfe-003", destinationId: "mock-wfe-006" },
      ],
      createdAt: "2025-01-20T10:00:00Z",
      updatedAt: "2025-05-01T14:30:00Z",
    },
    {
      id: "mock-wf-002",
      name: "Refund",
      description: "The path a returned item takes back through payment",
      elements: [
        {
          id: "mock-wfe-101",
          type: "event",
          position: { x: 60, y: 140 },
          label: "ReturnRequested",
          eventType: "start",
        },
        {
          id: "mock-wfe-102",
          type: "endpoint",
          position: { x: 320, y: 140 },
          label: "POST /refunds",
          detail: "user-service",
        },
      ],
      connectors: [
        { id: "mock-wfc-101", originId: "mock-wfe-101", destinationId: "mock-wfe-102" },
      ],
      createdAt: "2025-02-02T09:00:00Z",
      updatedAt: "2025-02-02T09:00:00Z",
    },
    {
      id: "mock-wf-003",
      name: "Nightly cleanup",
      description: "The purge-carts job starts the purge process every night at 03:30 Berlin time",
      elements: [
        {
          id: "mock-wfe-201",
          type: "cronJob",
          position: { x: 40, y: 120 },
          label: "purge-carts",
          detail: "30 3 * * * · Europe/Berlin",
        },
        {
          id: "mock-wfe-202",
          type: "process",
          position: { x: 300, y: 120 },
          label: "Purge Abandoned Carts",
          detail: "user-service",
        },
      ],
      connectors: [
        { id: "mock-wfc-201", originId: "mock-wfe-201", destinationId: "mock-wfe-202" },
      ],
      createdAt: "2025-02-03T09:00:00Z",
      updatedAt: "2025-02-03T09:00:00Z",
    },
  ],
};
