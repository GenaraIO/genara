import {
  type AccessActorType,
  type AccessEntry,
  type ProjectSpecification,
} from "@/types/index.js";

// Access Control Entry provider for managing access control entries within projects
export class AccessControlEntryProvider {
  project!: ProjectSpecification;

  constructor(project: ProjectSpecification) {
    this.project = project;
  }
  // List all access control entries for a project
  list(): Record<string, AccessEntry> {
    return this.project.accessControlAllowList ?? {};
  }

  // Get a specific access entry
  get(entryId: string): AccessEntry {
    const entry = this.project.accessControlAllowList[entryId];
    if (!entry)
      throw new Error(`Access entry with ID ${entryId} not found in project`);
    return entry;
  }

  // Set an access entry
  set(entryId: string, entry: AccessEntry): void {
    this.project.accessControlAllowList[entryId] = entry;
  }

  // Add a new access entry with auto-generated ID
  add(entry: AccessEntry): string {
    if (!entry.endpointId || !entry.actorType || !entry.actorRef) {
      throw new Error(
        "AccessEntry must have endpointId, actorType and actorRef",
      );
    }

    const entryId = access_id_generator(
      entry.endpointId,
      entry.actorType,
      entry.actorRef,
    );
    this.set(entryId, entry);
    return entryId;
  }

  // Check if access entry exists
  exists(entryId: string): boolean {
    return this.list()[entryId] !== undefined;
  }

  // List access entries for a specific endpoint
  findByEndpoint(endpointId: string): Record<string, AccessEntry> {
    const entries = this.list();
    const filtered: Record<string, AccessEntry> = {};

    for (const [id, entry] of Object.entries(entries)) {
      if (entry.endpointId === endpointId) {
        filtered[id] = entry;
      }
    }

    return filtered;
  }

  // List access entries for a specific service: SERVICE entries only, NAMED_ACTOR and ROLE never match.
  findByService(serviceId: string): Record<string, AccessEntry> {
    return this.findByActor("SERVICE", serviceId);
  }

  // List access entries for a specific actor (service, named actor or role).
  findByActor(
    actorType: AccessActorType,
    actorRef: string,
  ): Record<string, AccessEntry> {
    const entries = this.list();
    const filtered: Record<string, AccessEntry> = {};

    for (const [id, entry] of Object.entries(entries)) {
      if (entry.actorType === actorType && entry.actorRef === actorRef) {
        filtered[id] = entry;
      }
    }

    return filtered;
  }

  // Delete an access entry
  delete(entryId: string): boolean {
    if (this.project.accessControlAllowList[entryId]) {
      delete this.project.accessControlAllowList[entryId];
      return true;
    }
    return false;
  }

  // Check if a service is allowed to access an endpoint
  isServiceAllowed(endpointId: string, serviceId: string): boolean {
    return this.isActorAllowed(endpointId, "SERVICE", serviceId);
  }

  // Check if any actor (service, named actor or role) is allowed to access an endpoint
  isActorAllowed(
    endpointId: string,
    actorType: AccessActorType,
    actorRef: string,
  ): boolean {
    try {
      const entry = this.get(
        access_id_generator(endpointId, actorType, actorRef),
      );
      return entry.allowed;
    } catch {
      // Entry doesn't exist, default to false
      return false;
    }
  }

  // Get access entry by endpoint and service IDs (alternative to get by entryId)
  getByEndpointAndService(
    endpointId: string,
    serviceId: string,
  ): AccessEntry | undefined {
    return this.getByEndpointAndActor(endpointId, "SERVICE", serviceId);
  }

  // Get access entry by endpoint and actor (alternative to get by entryId)
  getByEndpointAndActor(
    endpointId: string,
    actorType: AccessActorType,
    actorRef: string,
  ): AccessEntry | undefined {
    try {
      return this.get(access_id_generator(endpointId, actorType, actorRef));
    } catch {
      return undefined;
    }
  }

  // Generate access entry ID (exposed for external use)
  generateId(endpointId: string, serviceId: string): string {
    return access_id_generator(endpointId, "SERVICE", serviceId);
  }

  // Generate access entry ID for any actor (exposed for external use)
  generateActorId(
    endpointId: string,
    actorType: AccessActorType,
    actorRef: string,
  ): string {
    return access_id_generator(endpointId, actorType, actorRef);
  }

  // List entries by description (partial match)
  findByDescription(searchTerm: string): Record<string, AccessEntry> {
    const entries = this.list();
    const filtered: Record<string, AccessEntry> = {};

    for (const [id, entry] of Object.entries(entries)) {
      if (entry.description?.toLowerCase().includes(searchTerm.toLowerCase())) {
        filtered[id] = entry;
      }
    }

    return filtered;
  }

  // Get access entry count
  count(): number {
    return Object.keys(this.list()).length;
  }

  deleteEndpointEntries(endpointId: string): void {
    const entries = this.project.accessControlAllowList;
    for (const entryId in entries) {
      if (entries[entryId]!.endpointId === endpointId) {
        delete entries[entryId];
      }
    }
  }

  deleteServiceEntries(serviceId: string): void {
    const entries = this.project.accessControlAllowList;
    for (const entryId in entries) {
      const entry = entries[entryId]!;
      if (entry.actorType === "SERVICE" && entry.actorRef === serviceId) {
        delete entries[entryId];
      }
    }
  }
}

function access_id_generator(
  endpointId: string,
  actorType: AccessActorType,
  actorRef: string,
) {
  // Improves performance by making IDs predictable
  // Uses separator to prevent ID collisions
  return `access_${endpointId}_${actorType}_${actorRef}`;
}
