export type { CreateServiceRequest, UpdateServiceRequest } from "@core/schemas/service";

export type ServiceResponse = {
  id: string;
  projectId: string;
  name: string;
  description?: string | null;
  baseUrl?: string | null;
  createdAt: string;
  updatedAt: string;
};
