export const MOCK_DATA_TYPE_REFERENCES: Record<string, Record<string, string[]>> = {
  "e-commerce-backend": {
    "mock-dt-001": ["User Service", "Order Service"],
    "mock-dt-002": ["Product Service", "Order Service"],
    "mock-dt-003": ["Order Service"],
    // Deliberately unreferenced, so the UI's "no references" branch is covered.
    "mock-dt-004": [],
  },
  "mobile-bff": {
    "mock-dt-005": ["API Gateway"],
    "mock-dt-006": ["Notification Service"],
  },
};
