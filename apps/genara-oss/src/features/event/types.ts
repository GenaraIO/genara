export interface EventResponse {
  id: string;
  projectId: string;
  name: string;
  description?: string | null;
  payloadDataTypeId: string;
  createdAt: string;
  updatedAt: string;
}
