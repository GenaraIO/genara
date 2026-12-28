import { Method, connectionIdOf, type ProjectSpecification } from "@/types/index.js";

const SIGNUP = connectionIdOf({ type: "actor", id: "ac_world" }, { type: "endpoint", id: "ep_1" });
const PROFILE = connectionIdOf({ type: "function", id: "fn_create_order" }, { type: "endpoint", id: "ep_2" });

const example_spec: ProjectSpecification = {
  name: "E-Commerce Platform",
  slug: "e-commerce-platfrom",
  id: "p1",
  updatedAt: new Date("13.6.2026"),
  createdAt: new Date("13.6.2026"),
  description:
    "A comprehensive e-commerce platform with microservices architecture supporting user management, product catalog, order processing, payments, notifications, and analytics.",

  // Environment Variables
  variables: {
    var_1: {
      id: "var_1",
      projectId: "p1",
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),

      name: "DATABASE_URL",
      description:
        "Primary database connection string for user and product data",
      value: "postgresql://localhost:5432/ecommerce",
      kind: "plaintext",
    },
    var_2: {
      id: "var_1",
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),

      projectId: "p1",
      name: "REDIS_URL",
      description:
        "Redis cache connection string for session management and caching",
      value: "redis://localhost:6379",
      kind: "plaintext",
    },
    var_3: {
      id: "var_1",
      projectId: "p1",

      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      name: "STRIPE_SECRET_KEY",
      description:
        "Stripe payment processor secret key for handling transactions",
      value: "",
      kind: "secret",
    },
    var_4: {
      id: "var_1",

      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      projectId: "p1",
      name: "JWT_SECRET",
      description: "Secret key for JSON Web Token signing and verification",
      value: "",
      kind: "secret",
    },
    var_5: {
      id: "var_1",
      projectId: "p1",

      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      name: "EMAIL_API_KEY",
      description: "SendGrid API key for transactional email notifications",
      value: "",
      kind: "secret",
    },
  },

  // Data Type Derivations
  derivations: {},

  // Global Data Types
  dataTypes: {
    dt_string: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "dt_string",
      projectId: "p1",
      name: "String",
      description: "UTF-8 text string",
      isPredefined: true,
    },
    dt_number: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "dt_number",
      projectId: "p1",
      name: "Number",
      description: "Numeric value (integer or decimal)",
      isPredefined: true,
    },
    dt_boolean: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "dt_boolean",
      projectId: "p1",
      name: "Boolean",
      description: "True or false value",
      isPredefined: true,
    },
    dt_datetime: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "dt_datetime",
      projectId: "p1",
      name: "DateTime",
      description: "ISO 8601 timestamp",
      isPredefined: true,
    },
    dt_uuid: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "dt_uuid",
      projectId: "p1",
      name: "UUID",
      description: "Universally unique identifier",
      isPredefined: true,
    },
    dt_user: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "dt_user",
      projectId: "p1",
      name: "User",
      description: "Complete user profile with authentication details",
      isPredefined: false,
    },
    dt_product: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "dt_product",
      projectId: "p1",
      name: "Product",
      description: "Product catalog item with pricing and inventory",
      isPredefined: false,
    },
    dt_order: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "dt_order",
      projectId: "p1",
      name: "Order",
      description: "Customer order with line items and shipping details",
      isPredefined: false,
    },
  },

  // Fields for Complex Data Types
  fields: {
    field_1: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "field_1",
      projectId: "p1",
      name: "id",
      parentDataTypeId: "dt_user",
      description: "Unique user identifier",
      isRequired: true,
      dataTypeId: "dt_uuid",
    },
    field_2: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "field_2",
      projectId: "p1",
      name: "email",
      parentDataTypeId: "dt_user",
      description: "User's email address for login",
      isRequired: true,
      dataTypeId: "dt_string",
    },
    field_3: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "field_3",
      projectId: "p1",
      name: "firstName",
      parentDataTypeId: "dt_user",
      description: "User's first name",
      isRequired: true,
      dataTypeId: "dt_string",
    },
  },

  // Microservices
  services: {
    svc_user: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "svc_user",
      projectId: "p1",
      name: "user-service",
      description:
        "Manages user authentication, registration, profiles, and account management",
    },
    svc_product: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "svc_product",
      projectId: "p1",
      name: "product-service",
      description:
        "Handles product catalog, search, inventory management, and product information",
    },
    svc_order: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "svc_order",
      projectId: "p1",
      name: "order-service",
      description:
        "Processes customer orders, manages order lifecycle, and coordinates fulfillment",
    },
  },

  // System Events
  events: {
    evt_1: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "evt_1",
      projectId: "p1",
      name: "UserRegistered",
      description:
        "Triggered when a new user successfully completes registration",
      payloadDataTypeId: "dt_user",
    },
    evt_2: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "evt_2",
      projectId: "p1",
      name: "ProductCreated",
      description: "Triggered when a new product is added to the catalog",
      payloadDataTypeId: "dt_product",
    },
    evt_3: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "evt_3",
      projectId: "p1",
      name: "OrderPlaced",
      description: "Triggered when customer successfully places an order",
      payloadDataTypeId: "dt_order",
    },
  },

  // API Endpoints
  endpoints: {
    ep_1: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "ep_1",
      projectId: "p1",
      name: "Register User", //path: register-user, function: registerUser
      description: "Creates a new user account with email and password",
      path: "register-user",
      method: Method.POST,
      serviceId: "svc_user",
      bodyDatatypeId: "dt_user",
    },
    ep_2: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "ep_2",
      projectId: "p1",
      path: "getUserProfile", //name: Get User Profile, function: getUserProfile
      name: "Get User Profile",
      description: "Retrieves complete user profile information",
      method: Method.GET,
      serviceId: "svc_user",
      pathParamDatatypeId: "dt_uuid",
    },
    ep_3: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "ep_3",
      projectId: "p1",
      name: "Create Product",
      description: "Adds a new product to the catalog",
      method: Method.POST,
      path: "create-product",
      serviceId: "svc_product",
      bodyDatatypeId: "dt_product",
    },
  },

  // Installed plugins, by reference: which plugin at which version with which parameters.
  // Replaces deploymentTechnologyPlugins/infrastructurePlugins, which carried a free-text
  // name and could express neither a pinned version nor what it applies to.
  plugins: [
    {
      id: "genara/dockerfile",
      version: "1.0.0",
      configuration: { baseImage: "node:24-slim" },
      appliesTo: [{ type: "service", id: "svc_1" }],
    },
    {
      id: "genara/prisma",
      version: "1.0.0",
      configuration: { provider: "postgresql" },
      appliesTo: [{ type: "service", id: "svc_1" }],
    },
  ],

  // Functions: units of work of a service, with an optional input and output type
  functions: {
    fn_onboard: {
      id: "fn_onboard",
      projectId: "p1",
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      name: "User Onboarding",
      description: "Complete process for new user registration and setup",
      serviceId: "svc_user",
      inputDataTypeId: "dt_user",
    },
    fn_create_order: {
      id: "fn_create_order",
      projectId: "p1",
      name: "Create Order",
      description: "Creates an order for a user",
      serviceId: "svc_order",
    },
  },

  // Who calls without being a workload
  actors: {
    ac_world: { id: "ac_world", name: "World", identity: { kind: "public" } },
  },

  // The one graph of connections: all access lives here
  connections: {
    [SIGNUP]: { id: SIGNUP, from: { type: "actor", id: "ac_world" }, to: { type: "endpoint", id: "ep_1" } },
    // The order service reads the user's profile when it creates an order.
    [PROFILE]: { id: PROFILE, from: { type: "function", id: "fn_create_order" }, to: { type: "endpoint", id: "ep_2" } },
  },

  // Flows: readable views that draw connections
  flows: {
    wf_1: {
      id: "wf_1",
      projectId: "p1",
      name: "Order Creation Flow",
      description: "Creating an order reads the user's profile",
      nodes: {
        n_order: { ref: { type: "function", id: "fn_create_order" }, position: { x: 100, y: 100 } },
        n_profile: { ref: { type: "endpoint", id: "ep_2" }, position: { x: 380, y: 100 } },
      },
      edges: { e_1: { connectionId: PROFILE, fromNode: "n_order", toNode: "n_profile" } },
    },
  },

  // Service-Variable Associations
  variableServiceAssociations: {
    vsa_1: {
      id: "vsa_1",
      projectId: "p1",
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      serviceId: "svc_user",
      variableId: "var_1",
    },
  },

  // Endpoint Response Data Type Associations
  endpointResponseDataTypeAssociations: {
    erd_1: {
      id: "erd_1",
      projectId: "p1",
      httpStatusCode: 200,
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      endpointId: "ep_1",
      dataTypeId: "dt_user",
    },
  },
};

export { example_spec };
