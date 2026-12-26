import type { ProjectSpecification } from "@genara-io/model";

export const SERVICE_ID = "svc-session";

/** A minimal, single-field / single-endpoint service. */
export function buildMinimalModel(): ProjectSpecification {
  const model = {
    name: "Demo Project",
    slug: "demo-project",
    variables: {
      varDbUrl: { id: "varDbUrl", name: "Database Url", description: "Postgres connection string" },
    },
    dataTypes: {
      STRING: { id: "STRING", name: "STRING", isPredefined: true },
      dtBody: { id: "dtBody", name: "Create Session Request", isPredefined: false },
    },
    derivations: {},
    fields: {
      fUser: { id: "fUser", name: "username", parentDataTypeId: "dtBody", dataTypeId: "STRING", isRequired: true },
    },
    services: {
      [SERVICE_ID]: {
        id: SERVICE_ID,
        name: "User Session",
        description: "Handles user sessions",
      },
    },
    events: {},
    endpoints: {
      ep1: {
        id: "ep1",
        name: "Create Session",
        description: "Creates a new session",
        method: "POST",
        path: "/sessions",
        serviceId: SERVICE_ID,
        bodyDatatypeId: "dtBody",
      },
    },
    functions: {},
    connections: {},
    flows: {},
    variableServiceAssociations: {
      vsa1: { id: "vsa1", serviceId: SERVICE_ID, variableId: "varDbUrl" },
    },
    endpointResponseDataTypeAssociations: {},
  };
  return model as unknown as ProjectSpecification;
}
