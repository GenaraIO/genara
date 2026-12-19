import type { ServiceResponse } from "@/features/service";

export const MOCK_SERVICES: Record<string, ServiceResponse[]> = {
  "e-commerce-backend": [
    {
      id: "mock-svc-001",
      projectId: "0b6f2a3e-4c5d-4e6f-8a7b-000000000001",
      name: "User Service",
      description: "Handles authentication, registration, and user profile management",
      baseUrl: "/api/users",
      createdAt: "2025-01-15T10:00:00Z",
      updatedAt: "2025-01-15T10:00:00Z",
    },
    {
      id: "mock-svc-002",
      projectId: "0b6f2a3e-4c5d-4e6f-8a7b-000000000001",
      name: "Product Service",
      description: "Manages the product catalog, categories, and inventory",
      baseUrl: "/api/products",
      createdAt: "2025-01-15T10:00:00Z",
      updatedAt: "2025-01-15T10:00:00Z",
    },
    {
      id: "mock-svc-003",
      projectId: "0b6f2a3e-4c5d-4e6f-8a7b-000000000001",
      name: "Order Service",
      description: "Processes customer orders, shopping cart, and order history",
      baseUrl: "/api/orders",
      createdAt: "2025-01-15T10:00:00Z",
      updatedAt: "2025-01-15T10:00:00Z",
    },
  ],
  "mobile-bff": [
    {
      id: "mock-svc-004",
      projectId: "0b6f2a3e-4c5d-4e6f-8a7b-000000000002",
      name: "API Gateway",
      description: "Routes and aggregates requests from the mobile client",
      baseUrl: "/api/gateway",
      createdAt: "2025-02-25T09:00:00Z",
      updatedAt: "2025-02-25T09:00:00Z",
    },
    {
      id: "mock-svc-005",
      projectId: "0b6f2a3e-4c5d-4e6f-8a7b-000000000002",
      name: "Notification Service",
      // null, not omitted: the backend serialises a service created without a description this way.
      description: null,
      baseUrl: "/api/notifications",
      createdAt: "2025-02-25T09:00:00Z",
      updatedAt: "2025-02-25T09:00:00Z",
    },
  ],
};
