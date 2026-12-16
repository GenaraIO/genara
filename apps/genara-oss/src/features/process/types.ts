export interface ProcessResponse {
  id: string;
  projectId: string;
  serviceId: string;
  name: string;
  description: string;
  createdAt: string;
  updatedAt: string;
}

/** The when: a schedule that starts processes; the workflows say which. */
export interface CronJobResponse {
  id: string;
  projectId: string;
  name: string;
  description: string | null;
  schedule: string;
  timezone: string;
  createdAt: string;
  updatedAt: string;
}

/** The one service a process runs on. */
export type ProcessOwner = { serviceId: string };

export const ownerOf = (process: Pick<ProcessResponse, "serviceId">): ProcessOwner => ({ serviceId: process.serviceId });

/** A stable string for an owner, for query keys and select values. */
export const ownerKey = (owner: ProcessOwner): string => `service:${owner.serviceId}`;

export const ownerFromKey = (key: string): ProcessOwner | undefined => {
  const prefix = "service:";
  return key.startsWith(prefix) && key.length > prefix.length ? { serviceId: key.slice(prefix.length) } : undefined;
};
