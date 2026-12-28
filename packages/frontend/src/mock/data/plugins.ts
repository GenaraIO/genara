import type {
  Plugin,
  PluginInstallation,
  PluginManifest,
  PluginVersion,
} from "@/features/plugin";

const ENGINES = { genara: "^2.0.0", spec: "^7.0.0" };

const putOnServices = (...ids: string[]): PluginInstallation["appliesTo"] => ids.map((id) => ({ type: "service", id }));

const classValidator: Plugin = {
  manifest: {
    manifestVersion: 2,
    id: "genara/class-validator",
    version: "0.14.2",
    displayName: "class-validator",
    vendor: "typestack",
    category: "validation",
    description:
      "Generates decorated classes instead of plain interfaces, so the request payloads validate themselves.",
    docsUrl: "https://github.com/typestack/class-validator",
    engines: ENGINES,
    main: "src/apply.ts",
    ownedPaths: ["src/**/dto"],
    dependencies: { "genara/nestjs": "^0.7.0" },
    extends: {},
    compatibleWith: {},
    conflictsWith: [],
    target: "service",
    appliesTo: ["service"],
    contributes: {
      options: [
        {
          key: "whitelist",
          kind: "boolean",
          label: "Strip unknown properties",
          description: "Removes payload fields that no decorator claims.",
          default: true,
        },
        {
          key: "errorHttpStatus",
          kind: "number",
          label: "Error status code",
          description: "Status returned when validation fails.",
          default: 400,
          min: 400,
          max: 499,
        },
      ],
      rules: [
        {
          id: "require-field-description",
          label: "Require a description per field",
          description:
            "Every field needs a description before the project can be generated.",
          default: "warn",
        },
      ],
      declarationStyles: [
        {
          id: "class-validator",
          label: "Validated class",
          description: "A class whose fields carry class-validator decorators.",
          badge: "DTO",
          imports: [
            "import { IsString, IsNumber, IsBoolean, IsOptional } from 'class-validator';",
          ],
        },
      ],
      modelDeclaration: {
        id: "class-validator",
        strategy: "class-validator",
        header: "export class {TypeName} {",
        footer: "}",
        fieldLine: "{annotations}  {name}{optional}: {type};",
        emptyBody: "  // no fields yet",
        annotationImport: "class-validator",
        optionalMarker: "?",
        arrayAnnotation: "IsArray",
        optionalAnnotation: "IsOptional",
        validation: "class-validator",
      },
      dataTypes: [
        {
          id: "Email",
          label: "Email",
          description: "A string that has to parse as an email address.",
          semantics: "string",
          mappings: {
            typescript: { type: "string", annotations: ["IsEmail"] },
          },
        },
      ],
    },
  },
  installation: {
    pluginId: "genara/class-validator",
    enabled: true,
    config: {
      options: { whitelist: true, errorHttpStatus: 400 },
      rules: { "require-field-description": "warn" },
    },
    appliesTo: [],
    updatedAt: "2025-05-01T14:30:00Z",
    version: "0.14.2",
  },
};

// The two config formats are both declared paths, so only the picked one is shown.
const eslint: Plugin = {
  manifest: {
    manifestVersion: 2,
    id: "genara/eslint",
    version: "9.24.0",
    displayName: "ESLint",
    vendor: "ESLint",
    category: "code-quality",
    description:
      "Lints the generated project with a rule set you choose. Writes the config file so every service is checked the same way.",
    docsUrl: "https://eslint.org/docs/latest/rules/",
    engines: ENGINES,
    main: "src/apply.ts",
    ownedPaths: ["eslint.config.mjs", ".eslintrc.json"],
    dependencies: { "genara/nestjs": "^0.7.0" },
    extends: { "genara/prettier": "^1.0.0" },
    compatibleWith: {},
    conflictsWith: [],
    target: "service",
    appliesTo: ["service"],
    contributes: {
      options: [
        {
          key: "configFormat",
          kind: "enum",
          label: "Config format",
          description: "Flat config is the default for ESLint 9 and up.",
          default: "eslint.config.mjs",
          values: [
            { value: "eslint.config.mjs", label: "eslint.config.mjs" },
            { value: ".eslintrc.json", label: ".eslintrc.json" },
          ],
        },
        {
          key: "typeChecked",
          kind: "boolean",
          label: "Type-aware linting",
          description:
            "Runs the rules that need the TypeScript program. Slower, catches more.",
          default: true,
        },
        {
          key: "maxWarnings",
          kind: "number",
          label: "Max warnings",
          description:
            "Fail the lint step above this many warnings. 0 disables the limit.",
          default: 0,
          min: 0,
          max: 1000,
        },
        {
          key: "ignores",
          kind: "paths",
          label: "Ignored paths",
          description: "Globs the linter skips.",
          default: ["dist", "node_modules"],
          placeholder: "dist",
          maxEntries: 20,
        },
      ],
      rules: [
        {
          id: "@typescript-eslint/no-floating-promises",
          label: "No floating promises",
          description: "An unawaited promise swallows its own rejection.",
          default: "error",
        },
        {
          id: "import/order",
          label: "Ordered imports",
          description: "Keeps the import block grouped and sorted.",
          default: "warn",
        },
      ],
    },
  },
  installation: {
    pluginId: "genara/eslint",
    enabled: true,
    config: {
      options: {
        configFormat: "eslint.config.mjs",
        typeChecked: true,
        maxWarnings: 0,
        ignores: ["dist", "node_modules"],
      },
      rules: {
        "@typescript-eslint/no-floating-promises": "error",
        "import/order": "warn",
      },
    },
    appliesTo: [],
    updatedAt: "2025-04-18T08:15:00Z",
    version: "9.24.0",
  },
};

// Offered, never installed — this is the branch that renders the "Install" action.
const prettier: Plugin = {
  manifest: {
    manifestVersion: 2,
    id: "genara/prettier",
    version: "3.5.3",
    displayName: "Prettier",
    vendor: "Prettier",
    category: "code-quality",
    description:
      "Formats every generated file the same way, so diffs stay about the change.",
    docsUrl: "https://prettier.io/docs/en/options.html",
    engines: ENGINES,
    main: "src/apply.ts",
    ownedPaths: [".prettierrc"],
    dependencies: { "genara/nestjs": "^0.7.0" },
    extends: {},
    compatibleWith: { "genara/eslint": "^1.0.0" },
    conflictsWith: [],
    target: "service",
    appliesTo: ["service"],
    contributes: {
      options: [
        {
          key: "printWidth",
          kind: "number",
          label: "Print width",
          description: "Column the formatter wraps at.",
          default: 100,
          min: 40,
          max: 200,
        },
        {
          key: "semi",
          kind: "boolean",
          label: "Semicolons",
          description: "Terminate statements with a semicolon.",
          default: true,
        },
      ],
    },
  },
  installation: {
    pluginId: "genara/prettier",
    enabled: false,
    config: { options: {}, rules: {} },
    appliesTo: [],
    updatedAt: null,
    version: "1.0.0",
  },
};

// No `category` on purpose: v2 makes it optional, and the UI has to keep offering this plugin.
const openApi: Plugin = {
  manifest: {
    manifestVersion: 2,
    id: "genara/swagger",
    version: "1.3.1",
    displayName: "OpenAPI",
    vendor: "Genara",
    description:
      "Writes an OpenAPI document from the endpoints and serves it next to the API.",
    engines: ENGINES,
    main: "src/apply.ts",
    ownedPaths: ["openapi.yaml"],
    dependencies: { "genara/nestjs": "^0.7.0" },
    extends: {},
    compatibleWith: {},
    conflictsWith: [],
    target: "service",
    appliesTo: ["service"],
    contributes: {
      options: [
        {
          key: "version",
          kind: "enum",
          label: "Spec version",
          description: "Which OpenAPI revision to emit.",
          default: "3.1",
          values: [
            { value: "3.1", label: "3.1" },
            { value: "3.0", label: "3.0" },
          ],
        },
      ],
      rules: [
        {
          id: "endpoint-summary",
          label: "Require an endpoint summary",
          description:
            "An endpoint without a summary shows up as an empty entry in the docs.",
          default: "warn",
        },
      ],
    },
  },
  installation: {
    pluginId: "genara/swagger",
    enabled: true,
    config: {
      options: { version: "3.1" },
      rules: { "endpoint-summary": "warn" },
    },
    // Scoped to a single service — covers the "not project-wide" label on the card.
    appliesTo: putOnServices("mock-svc-001"),
    updatedAt: "2025-03-02T16:45:00Z",
    version: "1.3.1",
  },
};

// plugin-service has one global catalog; installation state is per project, on project-service.
// The catalog serves each row under its manifest id with `path` and `artifactId` (the pin) next to it.
export const MOCK_NAMESPACE_ID = "3f8a1c52-6d47-4b90-a2e3-7c5d9b0e1f64";
const nameOf = (manifestId: string): string => manifestId.replace(/^genara\//, "");
export const mockPin = (manifestId: string): string => `${MOCK_NAMESPACE_ID}/${nameOf(manifestId)}`;

// The broker cards of an event: neither is installed.
const buildBroker = (id: string, displayName: string, vendor: string, description: string): PluginManifest => ({
  manifestVersion: 2,
  id,
  version: "1.0.0",
  displayName,
  vendor,
  category: "messaging",
  description,
  engines: ENGINES,
  main: "src/apply.ts",
  ownedPaths: [],
  dependencies: {},
  target: "project",
  appliesTo: ["event"],
  contributes: { messaging: { name: displayName } },
});

const kafka = buildBroker("genara/kafka", "Apache Kafka", "Apache", "Carries events through Kafka topics and writes a producer and a consumer for every framework.");
const nats = buildBroker("genara/nats", "NATS", "Synadia", "Carries events through NATS JetStream.");

export const MOCK_CATALOG: (PluginManifest & { path: string; artifactId: string })[] = [
  classValidator.manifest,
  eslint.manifest,
  openApi.manifest,
  prettier.manifest,
  kafka,
  nats,
].map((manifest) => ({ ...manifest, path: `genara/${nameOf(manifest.id)}`, artifactId: mockPin(manifest.id) }));

const DAY = 86_400_000;

// The current version two days old, with two earlier releases behind it.
export const mockPluginVersions = (pin: string): PluginVersion[] | null => {
  const manifest = MOCK_CATALOG.find((entry) => entry.artifactId === pin);
  if (!manifest) return null;
  const [major = 1, minor = 0, patch = 0] = manifest.version.split(".").map(Number);
  const earlier = [
    patch > 0 ? `${major}.${minor}.${patch - 1}` : null,
    minor > 0 ? `${major}.${minor - 1}.0` : null,
  ].filter((version): version is string => version !== null);
  return [manifest.version, ...earlier].map((version, index) => ({
    version,
    publishedAt: new Date(Date.now() - (2 + index * 21) * DAY).toISOString(),
    yanked: false,
  }));
};

const MOCK_INSTALLATIONS_BY_MANIFEST_ID: Record<string, PluginInstallation[]> = {
  "e-commerce-backend": [
    { ...classValidator.installation, appliesTo: putOnServices("mock-svc-001", "mock-svc-002", "mock-svc-003") },
    { ...eslint.installation, appliesTo: putOnServices("mock-svc-001", "mock-svc-002", "mock-svc-003") },
    openApi.installation,
  ],
  "mobile-bff": [
    { ...eslint.installation, appliesTo: putOnServices("mock-svc-004", "mock-svc-005") },
    { ...openApi.installation, appliesTo: putOnServices("mock-svc-004") },
  ],
};

// The backend stores and answers with the pin.
export const MOCK_INSTALLATIONS: Record<string, PluginInstallation[]> = Object.fromEntries(
  Object.entries(MOCK_INSTALLATIONS_BY_MANIFEST_ID).map(([slug, list]) => [
    slug,
    list.map((entry) => ({ ...entry, pluginId: mockPin(entry.pluginId) })),
  ]),
);
