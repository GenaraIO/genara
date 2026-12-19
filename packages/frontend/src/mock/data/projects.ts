import type { FindProjectsResponse, ProjectResponse } from "@/features/project";

export const MOCK_PROJECTS: ProjectResponse[] = [
  {
    id: "0b6f2a3e-4c5d-4e6f-8a7b-000000000001",
    name: "E-Commerce Backend",
    slug: "e-commerce-backend",
    description: "Microservice backend for the Genara e-commerce platform",
    architecture: "monolith",
    tags: ["python", "fastapi"],
    createdAt: "2025-01-10T10:00:00Z",
    updatedAt: "2025-05-01T14:30:00Z",
  },
  {
    id: "0b6f2a3e-4c5d-4e6f-8a7b-000000000002",
    name: "Mobile BFF",
    slug: "mobile-bff",
    description: "Backend-for-frontend layer serving the mobile application",
    architecture: "microservice",
    tags: ["typescript", "express"],
    createdAt: "2025-02-20T09:00:00Z",
    updatedAt: "2025-04-15T11:00:00Z",
  },
];

export const MOCK_FIND_PROJECTS: FindProjectsResponse = {
  data: MOCK_PROJECTS,
  total: MOCK_PROJECTS.length,
  page: 1,
  limit: 20,
};
