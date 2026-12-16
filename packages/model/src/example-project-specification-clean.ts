import { Method, type ProjectSpecification } from "@/types/index.js";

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
  // name and could express neither a pinned version nor a service scope.
  plugins: [
    {
      id: "io.genara.dockerfile",
      version: "1.0.0",
      enabled: true,
      configuration: { baseImage: "node:24-slim" },
      serviceIds: [],
    },
    {
      id: "io.genara.prisma",
      version: "1.0.0",
      enabled: true,
      configuration: { provider: "postgresql" },
      serviceIds: ["svc_1"],
    },
  ],

  // Business Workflows
  workflows: {
    wf_1: {
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      id: "wf_1",
      projectId: "p1",
      name: "Customer Registration Flow",
      description:
        "Complete user registration process from signup to email verification",
      elements: {
        elem_1: {
          type: "actor",
          name: "User Signup",
          description: "User fills out registration form",
          position: { x: 100, y: 100 },
        },
        elem_2: {
          type: "actor",
          name: "Validation Complete",
          description: "User account validated",
          position: { x: 300, y: 100 },
        },
      },
      connectors: {
        conn_1: {
          originId: "elem_1",
          destinationId: "elem_2",
        },
      },
    },
  },

  // Business Processes
  processes: {
    proc_1: {
      id: "proc_1",
      projectId: "p1",
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),

      name: "User Onboarding",
      description: "Complete process for new user registration and setup",
      serviceId: "svc_user",
    },
  },

  // Access Control Rules
  accessControlAllowList: {
    ac_1: {
      id: "ac_1",
      projectId: "p1",
      createdAt: new Date("13.06.2026"),
      updatedAt: new Date("13.06.2026"),
      endpointId: "ep_2",
      // Who may call, since the actor split: the description already said "Order service", the
      // entry just never carried it as data.
      actorType: "SERVICE",
      actorRef: "svc_order",
      serviceId: "svc_order",
      description: "Order service can access user profile for order creation",
      allowed: true,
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
