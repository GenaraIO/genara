import { COLUMN_TYPES, PLUGIN_ELEMENT_TYPES, SPEC_VERSION, type PluginElementType } from "@genara-io/model";
import { z } from "zod";
import { isValidRange, parseVersion, satisfies } from "./semver.js";
import { CONSTRAINT_FORMATS, findPatternIssue, type ConstraintFormat } from "@genara-io/declaration";
import { PLUGIN_ICONS, type PluginIconName } from "./plugin-icons.js";
import { RULE_SEVERITIES, type DatabaseGroup, type ServiceGroup } from "./config.js";

/**
 * Manifest v2. Deliberately without extension points: the base offers nothing, extenders adapt
 * to it and say so via dependencies/extends.
 *
 * `ownedPaths` came back (Betreiber-Entscheidung 2026-09-07): a static declaration, not derived
 * from a render — a plugin that has never run yet (not installed) still needs an answer to
 * "what would this write/remove", for the frontend's file-preview badge and for cleanup when a
 * plugin is disabled. Since SDK 0.2.1 the kernel enforces it: every file a plugin creates,
 * modifies or deletes must match an entry ("*" within a segment, "**" across segments), shared
 * files it merges into included.
 */

export const PLUGIN_CATEGORIES = [
  "foundation",
  "framework",
  "persistence",
  "validation",
  "code-quality",
  "api",
  "security",
  "deployment",
  "networking",
  "observability",
  "secrets",
  "infrastructure",
  "messaging",
] as const;
export type PluginCategory = (typeof PLUGIN_CATEGORIES)[number];

export const pluginId: z.ZodString = z
  .string()
  .trim()
  .min(3)
  .max(128)
  .regex(
    // A namespace path: lowercase segments joined by "/", two or more.
    /^[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)+$/,
    "Plugin id: a namespace path such as genara/zod",
  );

export const semverString: z.ZodString = z
  .string()
  .trim()
  .refine((value) => parseVersion(value) !== null, "Expected x.y.z");

export const semverRange: z.ZodString = z
  .string()
  .trim()
  .refine(
    isValidRange,
    "Expected a range like ^1.2.0, ~1.2.0, >=1 <2, 1.x or *",
  );

// Refused at the edge already: no path is ever a reason to leave the project directory.
export const pathEntrySchema: z.ZodString = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine(
    (entry) =>
      !entry.startsWith("/") &&
      !entry.includes("..") &&
      !/^[a-zA-Z]:/.test(entry),
    {
      message: "Path must be relative and must not traverse upwards",
    },
  );

/**
 * A picture file of the plugin, inside the plugin folder: a relative path to a PNG. Only PNG, as VS Code does: an SVG can
 * carry script (Open VSX, CVE-2026-4983), so the registry refuses it with ERR_ICON_TYPE and the manifest refuses its path.
 */
// A relative file in the plugin folder, as the registry takes it: "icon.png", "assets/icon-dark.png"; no "/x", "..", "\\" or spaces.
export const ICON_PATH: RegExp = /^(?!.*(?:^|\/)\.\.?(?:\/|$))[A-Za-z0-9_.-]+(?:\/[A-Za-z0-9_.-]+)*$/;

export const iconPathSchema: z.ZodString = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .refine((entry) => ICON_PATH.test(entry), {
    message: "Path must be relative to the plugin folder: letters, digits, _ . - and /, no .. and no leading /",
  })
  .refine((entry) => /\.png$/i.test(entry), {
    error: (issue) =>
      /\.svg$/i.test(String(issue.input))
        ? "SVG is refused, an icon file is a PNG: an SVG can carry script"
        : "Neither a name from PLUGIN_ICONS nor the path of a PNG in the plugin folder",
  });

export const ruleSeveritySchema: z.ZodEnum<{
  off: "off";
  warn: "warn";
  error: "error";
}> = z.enum(RULE_SEVERITIES);

const optionBase = {
  key: z.string().min(1),
  label: z.string().min(1),
  description: z.string().optional(),
  // Shown next to the field once a person changes a saved value: what the change does to a running project.
  changeWarning: z.string().min(1).max(500).optional(),
};

// A text option's pattern runs against user input in the browser and in plugin-service.
// The length is capped before the pattern is tried, and the pattern is compiled once at parse.
export const MAX_TEXT_LENGTH = 200;
const MAX_TEXT_ENTRIES = 50;
const textLimits = {
  pattern: z.string().min(1).max(200),
  maxLength: z.number().int().min(1).max(MAX_TEXT_LENGTH),
  placeholder: z.string().optional(),
};

/** The pattern of a text option as a whole-value match; throws on a pattern that does not compile. */
export function compileTextPattern(pattern: string): RegExp {
  // The pattern must match the entire value, not a part of it: anchored at both ends.
  return new RegExp(`^(?:${pattern})$`);
}

/** Why a value does not fit a text option, or null when it does. The length is checked before the pattern. */
export function checkTextValue(
  option: { pattern: string; maxLength: number },
  value: string,
): string | null {
  if (value.length > option.maxLength) return `Longer than ${option.maxLength} characters`;
  return compileTextPattern(option.pattern).test(value) ? null : "Does not match the allowed format";
}

const MAX_SERVICE_GROUPS = 20;
const MAX_SERVICES_PER_GROUP = 200;

// A group name becomes a folder name: lowercase letters, digits and dashes, starting with a letter, 1-40 chars.
const GROUP_NAME = /^[a-z][a-z0-9-]{0,39}$/;

const serviceGroupSchema: z.ZodObject<
  { name: z.ZodString; serviceIds: z.ZodArray<z.ZodString> },
  z.core.$strict
> = z
  .object({
    name: z.string().regex(GROUP_NAME),
    serviceIds: z.array(z.string().min(1)).min(1).max(MAX_SERVICES_PER_GROUP),
  })
  .strict();

const databaseGroupSchema: z.ZodObject<
  { name: z.ZodString; databaseIds: z.ZodArray<z.ZodString> },
  z.core.$strict
> = z
  .object({
    name: z.string().regex(GROUP_NAME),
    databaseIds: z.array(z.string().min(1)).min(1).max(MAX_SERVICES_PER_GROUP),
  })
  .strict();

/** What a `groups` option sorts into groups: the services of the project or its databases. */
export const GROUP_SUBJECTS = ["services", "databases"] as const;
export type GroupSubject = (typeof GROUP_SUBJECTS)[number];

type AnyGroup = ServiceGroup | DatabaseGroup;

/** The members of a group: serviceIds for services, databaseIds for databases. */
export const groupMembersOf = (group: AnyGroup): string[] => ("serviceIds" in group ? group.serviceIds : group.databaseIds);

function checkGroupList(groups: readonly AnyGroup[], noun: string): string | null {
  const names = new Set<string>();
  const members = new Set<string>();
  for (const group of groups) {
    if (names.has(group.name)) return `The group name "${group.name}" is used twice`;
    names.add(group.name);
    for (const id of groupMembersOf(group)) {
      if (members.has(id)) return `A ${noun} can belong to one group only`;
      members.add(id);
    }
  }
  return null;
}

/** Why a list of groups is not allowed, or null: two groups with one name, or a service in two groups. */
export function checkServiceGroups(groups: readonly ServiceGroup[]): string | null {
  return checkGroupList(groups, "service");
}

/** The same check for groups of databases: two groups with one name, or a database in two groups. */
export function checkDatabaseGroups(groups: readonly DatabaseGroup[]): string | null {
  return checkGroupList(groups, "database");
}

export const serviceGroupListSchema = (maxGroups: number): z.ZodType<ServiceGroup[]> =>
  z.array(serviceGroupSchema).max(maxGroups).superRefine((groups, ctx) => {
    const problem = checkServiceGroups(groups);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

const databaseGroupListSchema = (maxGroups: number): z.ZodType<DatabaseGroup[]> =>
  z.array(databaseGroupSchema).max(maxGroups).superRefine((groups, ctx) => {
    const problem = checkDatabaseGroups(groups);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });

export const groupListSchema = (of: GroupSubject, maxGroups: number): z.ZodType<AnyGroup[]> =>
  of === "services" ? serviceGroupListSchema(maxGroups) : databaseGroupListSchema(maxGroups);

export const pluginOptionSchema: z.ZodDiscriminatedUnion<
  [
    z.ZodObject<
      {
        kind: z.ZodLiteral<"boolean">;
        default: z.ZodBoolean;
        initial: z.ZodOptional<z.ZodBoolean>;
        key: z.ZodString;
        label: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        changeWarning: z.ZodOptional<z.ZodString>;
      },
      z.core.$strip
    >,
    z.ZodObject<
      {
        kind: z.ZodLiteral<"number">;
        default: z.ZodNumber;
        min: z.ZodNumber;
        max: z.ZodNumber;
        key: z.ZodString;
        label: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        changeWarning: z.ZodOptional<z.ZodString>;
      },
      z.core.$strip
    >,
    z.ZodObject<
      {
        kind: z.ZodLiteral<"enum">;
        default: z.ZodString;
        values: z.ZodArray<
          z.ZodObject<{ value: z.ZodString; label: z.ZodString; description: z.ZodOptional<z.ZodString> }, z.core.$strip>
        >;
        key: z.ZodString;
        label: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        changeWarning: z.ZodOptional<z.ZodString>;
      },
      z.core.$strip
    >,
    z.ZodObject<
      {
        kind: z.ZodLiteral<"paths">;
        default: z.ZodArray<z.ZodString>;
        placeholder: z.ZodOptional<z.ZodString>;
        maxEntries: z.ZodNumber;
        key: z.ZodString;
        label: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        changeWarning: z.ZodOptional<z.ZodString>;
      },
      z.core.$strip
    >,
    z.ZodObject<
      {
        kind: z.ZodLiteral<"text">;
        default: z.ZodString;
        pattern: z.ZodString;
        maxLength: z.ZodNumber;
        placeholder: z.ZodOptional<z.ZodString>;
        key: z.ZodString;
        label: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        changeWarning: z.ZodOptional<z.ZodString>;
      },
      z.core.$strip
    >,
    z.ZodObject<
      {
        kind: z.ZodLiteral<"texts">;
        default: z.ZodArray<z.ZodString>;
        pattern: z.ZodString;
        maxLength: z.ZodNumber;
        maxEntries: z.ZodNumber;
        placeholder: z.ZodOptional<z.ZodString>;
        key: z.ZodString;
        label: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        changeWarning: z.ZodOptional<z.ZodString>;
      },
      z.core.$strip
    >,
    z.ZodObject<
      {
        kind: z.ZodLiteral<"serviceGroups">;
        default: z.ZodArray<typeof serviceGroupSchema>;
        maxGroups: z.ZodNumber;
        key: z.ZodString;
        label: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        changeWarning: z.ZodOptional<z.ZodString>;
      },
      z.core.$strip
    >,
    z.ZodObject<
      {
        kind: z.ZodLiteral<"groups">;
        of: z.ZodEnum<{ services: "services"; databases: "databases" }>;
        default: z.ZodArray<z.ZodUnion<readonly [typeof serviceGroupSchema, typeof databaseGroupSchema]>>;
        maxGroups: z.ZodNumber;
        key: z.ZodString;
        label: z.ZodString;
        description: z.ZodOptional<z.ZodString>;
        changeWarning: z.ZodOptional<z.ZodString>;
      },
      z.core.$strip
    >,
  ],
  "kind"
> = z.discriminatedUnion("kind", [
  // `initial` is what a new installation stores; one without a stored value keeps `default`, so existing projects do not change.
  z.object({ ...optionBase, kind: z.literal("boolean"), default: z.boolean(), initial: z.boolean().optional() }),
  z.object({
    ...optionBase,
    kind: z.literal("number"),
    default: z.number().int(),
    min: z.number().int(),
    max: z.number().int(),
  }),
  z.object({
    ...optionBase,
    kind: z.literal("enum"),
    default: z.string(),
    values: z
      .array(z.object({ value: z.string().min(1), label: z.string().min(1), description: z.string().optional() }))
      .min(1),
  }),
  z.object({
    ...optionBase,
    kind: z.literal("paths"),
    default: z.array(pathEntrySchema),
    placeholder: z.string().optional(),
    maxEntries: z.number().int().positive(),
  }),
  z.object({
    ...optionBase,
    ...textLimits,
    kind: z.literal("text"),
    default: z.string(),
  }),
  z.object({
    ...optionBase,
    ...textLimits,
    kind: z.literal("texts"),
    default: z.array(z.string()),
    maxEntries: z.number().int().positive().max(MAX_TEXT_ENTRIES),
  }),
  z.object({
    ...optionBase,
    kind: z.literal("serviceGroups"),
    default: z.array(serviceGroupSchema),
    maxGroups: z.number().int().positive().max(MAX_SERVICE_GROUPS),
  }),
  z.object({
    ...optionBase,
    kind: z.literal("groups"),
    of: z.enum(GROUP_SUBJECTS),
    default: z.array(z.union([serviceGroupSchema, databaseGroupSchema])),
    maxGroups: z.number().int().positive().max(MAX_SERVICE_GROUPS),
  }),
]);

export const pluginRuleSchema: z.ZodObject<
  {
    id: z.ZodString;
    label: z.ZodString;
    description: z.ZodString;
    default: typeof ruleSeveritySchema;
    docsUrl: z.ZodOptional<z.ZodURL>;
  },
  z.core.$strip
> = z.object({
  id: z.string().min(1),
  label: z.string().min(1),
  description: z.string(),
  default: ruleSeveritySchema,
  docsUrl: z.httpUrl().optional(),
});

const typeMappingSchema: z.ZodObject<
  {
    type: z.ZodOptional<z.ZodString>;
    imports: z.ZodOptional<z.ZodArray<z.ZodString>>;
    annotations: z.ZodOptional<z.ZodArray<z.ZodString>>;
    externalAnnotations: z.ZodOptional<
      z.ZodArray<z.ZodObject<{ name: z.ZodString; argument: z.ZodString }, z.core.$strict>>
    >;
    arrayTemplate: z.ZodOptional<z.ZodString>;
    optionalTemplate: z.ZodOptional<z.ZodString>;
  },
  z.core.$strict
> = z
  .object({
    type: z.string().optional(),
    imports: z.array(z.string()).optional(),
    annotations: z.array(z.string()).optional(),
    externalAnnotations: z.array(z.object({ name: z.string(), argument: z.string() }).strict()).optional(),
    arrayTemplate: z.string().optional(),
    optionalTemplate: z.string().optional(),
  })
  .strict();

const constraintMappingSchema: z.ZodObject<
  {
    check: z.ZodOptional<z.ZodString>;
    type: z.ZodOptional<z.ZodString>;
    annotation: z.ZodOptional<z.ZodString>;
    annotationArgs: z.ZodOptional<z.ZodString>;
    eachAnnotationArgs: z.ZodOptional<z.ZodString>;
    imports: z.ZodOptional<z.ZodArray<z.ZodString>>;
  },
  z.core.$strict
> = z
  .object({
    check: z.string().min(1).optional(),
    type: z.string().min(1).optional(),
    annotation: z.string().min(1).optional(),
    annotationArgs: z.string().optional(),
    eachAnnotationArgs: z.string().optional(),
    imports: z.array(z.string()).optional(),
  })
  .strict();

export const TYPE_SEMANTICS = [
  "text",
  "number",
  "integer",
  "boolean",
  "temporal",
  "binary",
  "structured",
  "opaque",
] as const;

const dataTypeContributionSchema: z.ZodObject<
  {
    id: z.ZodString;
    label: z.ZodString;
    description: z.ZodOptional<z.ZodString>;
    semantics: z.ZodEnum<{
      text: "text";
      number: "number";
      integer: "integer";
      boolean: "boolean";
      temporal: "temporal";
      binary: "binary";
      structured: "structured";
      opaque: "opaque";
    }>;
    base: z.ZodOptional<z.ZodString>;
    mappings: z.ZodRecord<z.ZodString, typeof typeMappingSchema>;
  },
  z.core.$strict
> = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    description: z.string().optional(),
    semantics: z.enum(TYPE_SEMANTICS),
    // Id of the core type the spec stores instead when this plugin is absent (MONEY -> DOUBLE).
    base: z.string().min(1).optional(),
    mappings: z.record(z.string(), typeMappingSchema),
  })
  .strict();

const declarationPreviewSchema: z.ZodObject<
  {
    header: z.ZodString;
    footer: z.ZodString;
    fieldLine: z.ZodString;
    typeMap: z.ZodRecord<z.ZodString, z.ZodString>;
    fallbackType: z.ZodString;
    arrayTemplate: z.ZodOptional<z.ZodString>;
    optionalTemplate: z.ZodOptional<z.ZodString>;
    optionalMarker: z.ZodOptional<z.ZodString>;
    annotationMap: z.ZodOptional<
      z.ZodRecord<z.ZodString, z.ZodArray<z.ZodString>>
    >;
    optionalAnnotation: z.ZodOptional<z.ZodString>;
    requiredAnnotation: z.ZodOptional<z.ZodString>;
    emptyBody: z.ZodString;
  },
  z.core.$strict
> = z
  .object({
    header: z.string(),
    footer: z.string(),
    fieldLine: z.string(),
    typeMap: z.record(z.string(), z.string()),
    fallbackType: z.string(),
    arrayTemplate: z.string().optional(),
    optionalTemplate: z.string().optional(),
    optionalMarker: z.string().optional(),
    annotationMap: z.record(z.string(), z.array(z.string())).optional(),
    optionalAnnotation: z.string().optional(),
    requiredAnnotation: z.string().optional(),
    emptyBody: z.string(),
  })
  .strict();

const declarationStyleSchema: z.ZodObject<
  {
    id: z.ZodString;
    label: z.ZodString;
    description: z.ZodString;
    badge: z.ZodString;
    imports: z.ZodOptional<z.ZodArray<z.ZodString>>;
    preview: z.ZodOptional<typeof declarationPreviewSchema>;
  },
  z.core.$strict
> = z
  .object({
    id: z.string().min(1),
    label: z.string().min(1),
    description: z.string(),
    badge: z.string().min(1),
    imports: z.array(z.string()).optional(),
    // Optional since 0.1.17: the preview renders from `modelDeclaration` through
    // plugin-sdk/declaration. A manifest that still carries one is read, never rendered.
    preview: declarationPreviewSchema.optional(),
  })
  .strict();

const modelDeclarationSchema: z.ZodObject<
  {
    id: z.ZodString;
    strategy: z.ZodString;
    language: z.ZodOptional<z.ZodString>;
    header: z.ZodString;
    footer: z.ZodString;
    fieldLine: z.ZodString;
    emptyBody: z.ZodString;
    imports: z.ZodOptional<z.ZodArray<z.ZodString>>;
    annotationImport: z.ZodOptional<z.ZodString>;
    optionalMarker: z.ZodOptional<z.ZodString>;
    arrayTemplate: z.ZodOptional<z.ZodString>;
    optionalTemplate: z.ZodOptional<z.ZodString>;
    arrayAnnotation: z.ZodOptional<z.ZodString>;
    optionalAnnotation: z.ZodOptional<z.ZodString>;
    optionalAnnotationArgument: z.ZodOptional<z.ZodString>;
    nullishAnnotation: z.ZodOptional<z.ZodString>;
    enumAnnotation: z.ZodOptional<z.ZodString>;
    kind: z.ZodOptional<z.ZodLiteral<"enum">>;
    nameCase: z.ZodOptional<z.ZodEnum<{ constant: "constant"; pascal: "pascal"; snake: "snake" }>>;
    valueCase: z.ZodOptional<z.ZodEnum<{ constant: "constant"; pascal: "pascal"; snake: "snake" }>>;
    validation: z.ZodOptional<
      z.ZodEnum<{ "class-validator": "class-validator"; schema: "schema"; none: "none" }>
    >;
    schemaExpression: z.ZodOptional<z.ZodString>;
    constraintTemplate: z.ZodOptional<z.ZodString>;
    constraintSeparator: z.ZodOptional<z.ZodString>;
    aliasTemplate: z.ZodOptional<z.ZodString>;
    aliasImports: z.ZodOptional<z.ZodArray<z.ZodString>>;
    aliasConfig: z.ZodOptional<z.ZodString>;
    nullableTemplate: z.ZodOptional<z.ZodString>;
    nullishTemplate: z.ZodOptional<z.ZodString>;
    nullableAnnotation: z.ZodOptional<z.ZodString>;
    nullableAnnotationArgument: z.ZodOptional<z.ZodString>;
  },
  z.core.$strict
> = z
  .object({
    id: z.string().min(1),
    strategy: z.string(),
    // Which language profile renders it; absent means the host's default (typescript).
    language: z.string().min(1).optional(),
    header: z.string(),
    footer: z.string(),
    fieldLine: z.string(),
    emptyBody: z.string(),
    imports: z.array(z.string()).optional(),
    annotationImport: z.string().optional(),
    optionalMarker: z.string().optional(),
    arrayTemplate: z.string().optional(),
    optionalTemplate: z.string().optional(),
    arrayAnnotation: z.string().optional(),
    optionalAnnotation: z.string().optional(),
    optionalAnnotationArgument: z.string().optional(),
    nullishAnnotation: z.string().optional(),
    enumAnnotation: z.string().optional(),
    kind: z.literal("enum").optional(),
    nameCase: z.enum(["constant", "pascal", "snake"]).optional(),
    valueCase: z.enum(["constant", "pascal", "snake"]).optional(),
    validation: z.enum(["class-validator", "schema", "none"]).optional(),
    schemaExpression: z.string().optional(),
    constraintTemplate: z.string().optional(),
    constraintSeparator: z.string().optional(),
    aliasTemplate: z.string().optional(),
    aliasImports: z.array(z.string()).optional(),
    aliasConfig: z.string().optional(),
    nullableTemplate: z.string().optional(),
    nullishTemplate: z.string().optional(),
    nullableAnnotation: z.string().optional(),
    nullableAnnotationArgument: z.string().optional(),
  })
  .strict();

// What a persistence plugin stores, abstractly. Matches the kind of a database in the spec.
export const PERSISTENCE_SCOPES = ["relational", "collection", "keyvalue", "vector"] as const;

// A list a column can hold on this engine; a column names it as "<pin>/<id>" in its `listType`, the pin being <namespaceId>/<name>.
const listTypeSchema: z.ZodObject<
  {
    id: z.ZodString;
    name: z.ZodString;
    elementTypes: z.ZodArray<z.ZodEnum<{ [K in (typeof COLUMN_TYPES)[number]]: K }>>;
  },
  z.core.$strict
> = z
  .object({
    // Lower-case letters, digits and dashes, starting with a letter: names the list type inside the plugin, e.g. "array".
    id: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/),
    name: z.string().min(1),
    elementTypes: z.array(z.enum(COLUMN_TYPES)).min(1),
  })
  .strict();

const persistenceSchema: z.ZodObject<
  {
    id: z.ZodString;
    scope: z.ZodEnum<{ relational: "relational"; collection: "collection"; keyvalue: "keyvalue"; vector: "vector" }>;
    name: z.ZodString;
    mark: z.ZodString;
    description: z.ZodString;
    tags: z.ZodOptional<z.ZodArray<z.ZodString>>;
    library: z.ZodOptional<z.ZodObject<{ name: z.ZodString; detail: z.ZodString }, z.core.$strict>>;
    listTypes: z.ZodOptional<z.ZodArray<typeof listTypeSchema>>;
  },
  z.core.$strict
> = z
  .object({
    // Lower-case letters, digits and dashes, starting with a letter: names the offering inside the plugin, e.g. "sqlite".
    id: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/),
    scope: z.enum(PERSISTENCE_SCOPES),
    name: z.string().min(1),
    // The 1-3 letter mark the picker draws, e.g. "Pg".
    mark: z.string().min(1).max(3),
    description: z.string(),
    tags: z.array(z.string().min(1)).max(8).optional(),
    // The data library the plugin generates against, shown next to the offering.
    library: z.object({ name: z.string().min(1), detail: z.string() }).strict().optional(),
    // The lists a column may hold here. None means the engine holds no list; a list is then a table of its own.
    listTypes: z.array(listTypeSchema).max(10).optional(),
  })
  .strict();

// How a plugin runs a cron job of the spec, which carries no runtime: it runs the cron jobs it applies to.
const jobRuntimeSchema: z.ZodObject<
  {
    id: z.ZodString;
    name: z.ZodString;
    mark: z.ZodString;
    description: z.ZodString;
  },
  z.core.$strict
> = z
  .object({
    // Lower-case letters, digits and dashes, starting with a letter: names the way of running inside the plugin, e.g. "workload".
    id: z.string().regex(/^[a-z][a-z0-9-]{1,31}$/),
    name: z.string().min(1),
    // The 1-3 letter mark the picker draws, e.g. "Wl".
    mark: z.string().min(1).max(3),
    description: z.string(),
  })
  .strict();

type RuntimeCopy = { from?: "build"; source: string; target: string };
type RuntimeToolchain = { name: string; image: string; install: string[] };
type RuntimeTest = { run: string[]; junit: string; coverage?: string };
type RuntimeBuilder = { image: string; copy: string[]; run: string[] };

/** How an imported repo shows a plugin: one of `dependencies` named in one of the manifest `files`. */
export type DetectRule = { files: string[]; dependencies: string[] };

/** The merged profile infra plugins render from: the language's defaults with the framework's part on top. */
export type RuntimeProfile = {
  language: string;
  detect: DetectRule;
  toolchain: RuntimeToolchain;
  test: RuntimeTest;
  build?: { run: string[]; artifacts: string[] };
  container: {
    strategy: "dockerfile";
    builder?: RuntimeBuilder;
    image: string;
    env?: Record<string, string>;
    copy: RuntimeCopy[];
    entrypoint?: string[];
    cmd?: string[];
    ignore: string[];
  };
  features?: Record<string, string | number | boolean>;
};

/** What every framework of one language shares: toolchain, default test run and the container base. A language plugin carries it. */
export type LanguageRuntime = {
  language: string;
  toolchain: RuntimeToolchain;
  test?: RuntimeTest;
  container: {
    strategy: "dockerfile";
    builder?: RuntimeBuilder;
    image: string;
    env?: Record<string, string>;
    copy?: RuntimeCopy[];
    ignore: string[];
  };
};

/** A framework's own part: how it is detected and started, plus any default of its language it overrides. */
export type FrameworkRuntime = {
  language: string;
  detect: DetectRule;
  toolchain?: RuntimeToolchain;
  test?: RuntimeTest;
  build?: { run: string[]; artifacts: string[] };
  container?: {
    strategy?: "dockerfile";
    builder?: RuntimeBuilder;
    image?: string;
    env?: Record<string, string>;
    copy?: RuntimeCopy[];
    entrypoint?: string[];
    cmd?: string[];
    ignore?: string[];
  };
  features?: Record<string, string | number | boolean>;
};

const commandList = z.array(z.string().min(1)).min(1);
const names = z.array(z.string().min(1));

const toolchainSchema = z
  .object({
    // Lower-case letters, digits and dashes, starting with a letter: names the shared install step, e.g. "bun".
    name: z.string().regex(/^[a-z][a-z0-9-]{0,31}$/),
    image: z.string().min(1),
    install: commandList,
  })
  .strict();
const testSchema = z.object({ run: commandList, junit: z.string().min(1), coverage: z.string().min(1).optional() }).strict();
const builderSchema = z.object({ image: z.string().min(1), copy: names, run: commandList }).strict();
// Environment variable names: a letter or underscore, then letters, digits and underscores.
const envSchema = z.record(z.string().regex(/^[A-Za-z_][A-Za-z0-9_]*$/), z.string());
const copySchema = z.array(
  z.object({ from: z.literal("build").optional(), source: z.string().min(1), target: z.string().min(1) }).strict(),
);
// Room for a second strategy (e.g. buildpacks) without breaking the schema.
const strategySchema = z.literal("dockerfile");

const languageRuntimeSchema: z.ZodType<LanguageRuntime> = z
  .object({
    language: z.string().min(1),
    toolchain: toolchainSchema,
    test: testSchema.optional(),
    container: z
      .object({
        strategy: strategySchema,
        builder: builderSchema.optional(),
        image: z.string().min(1),
        env: envSchema.optional(),
        copy: copySchema.optional(),
        ignore: names,
      })
      .strict(),
  })
  .strict();

const detectSchema: z.ZodType<DetectRule> = z
  .object({ files: z.array(z.string().min(1)).min(1), dependencies: z.array(z.string().min(1)).min(1) })
  .strict();

// Every part but language and detection may come from the language plugin; the merge checks the whole.
const frameworkRuntimeSchema: z.ZodType<FrameworkRuntime> = z
  .object({
    language: z.string().min(1),
    detect: detectSchema,
    toolchain: toolchainSchema.optional(),
    test: testSchema.optional(),
    build: z.object({ run: commandList, artifacts: z.array(z.string().min(1)).min(1) }).strict().optional(),
    container: z
      .object({
        strategy: strategySchema.optional(),
        builder: builderSchema.optional(),
        image: z.string().min(1).optional(),
        env: envSchema.optional(),
        copy: copySchema.optional(),
        entrypoint: commandList.optional(),
        cmd: commandList.optional(),
        ignore: names.optional(),
      })
      .strict()
      .optional(),
    features: z.record(z.string(), z.union([z.string(), z.number(), z.boolean()])).optional(),
  })
  .strict();

// An endpoint of the tool the plugin knows: an arrow in a workflow may point at it by `key`. Letters, digits, "-" and "_", 1-60 chars.
const toolEndpointSchema: z.ZodObject<
  { key: z.ZodString; name: z.ZodString; description: z.ZodOptional<z.ZodString> },
  z.core.$strict
> = z
  .object({
    key: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/),
    name: z.string().min(1).max(100),
    description: z.string().max(500).optional(),
  })
  .strict();

// What a plugin for an external tool says about the tool it is installed on: what it is called and which endpoints arrows may name.
const externalToolSchema: z.ZodObject<
  { name: z.ZodString; description: z.ZodString; endpoints: z.ZodOptional<z.ZodArray<typeof toolEndpointSchema>> },
  z.core.$strict
> = z
  .object({
    name: z.string().min(1).max(100),
    description: z.string().min(1).max(500),
    endpoints: z.array(toolEndpointSchema).max(50).optional(),
  })
  .strict();

// A broker: the client it writes into every app that sends or receives an event it applies to.
const messagingSchema: z.ZodObject<
  { name: z.ZodString; variables: z.ZodOptional<z.ZodArray<z.ZodString>> },
  z.core.$strict
> = z
  .object({
    // Names the client in code, "Kafka" for KafkaService: a capital letter, then letters and digits.
    name: z.string().regex(/^[A-Z][A-Za-z0-9]{1,39}$/),
    // The environment variables the client reads: capital letters, digits and "_", a letter first.
    variables: z.array(z.string().regex(/^[A-Z][A-Z0-9_]{0,99}$/)).max(20).optional(),
  })
  .strict();

// The callers a runtime check can enforce (spec 13.0.0): a service by its identity, a role, any valid token. PUBLIC needs no check.
const accessActorTypeSchema: z.ZodEnum<{ SERVICE: "SERVICE"; ROLE: "ROLE"; AUTHENTICATED: "AUTHENTICATED" }> = z.enum(["SERVICE", "ROLE", "AUTHENTICATED"]);

// Turns on the graph's database layout for the databases of these kinds the plugin applies to.
const databaseLayoutSchema: z.ZodObject<
  { kinds: z.ZodArray<z.ZodEnum<{ [K in (typeof PERSISTENCE_SCOPES)[number]]: K }>> },
  z.core.$strict
> = z.object({ kinds: z.array(z.enum(PERSISTENCE_SCOPES)).min(1).max(PERSISTENCE_SCOPES.length) }).strict();

const contributesSchema: z.ZodObject<
  {
    options: z.ZodOptional<z.ZodArray<typeof pluginOptionSchema>>;
    rules: z.ZodOptional<z.ZodArray<typeof pluginRuleSchema>>;
    dataTypes: z.ZodOptional<z.ZodArray<typeof dataTypeContributionSchema>>;
    typeMappings: z.ZodOptional<
      z.ZodRecord<
        z.ZodString,
        z.ZodRecord<z.ZodString, typeof typeMappingSchema>
      >
    >;
    constraintMappings: z.ZodOptional<
      z.ZodRecord<z.ZodString, z.ZodRecord<z.ZodString, typeof constraintMappingSchema>>
    >;
    declarationStyles: z.ZodOptional<z.ZodArray<typeof declarationStyleSchema>>;
    modelDeclaration: z.ZodOptional<typeof modelDeclarationSchema>;
    persistence: z.ZodOptional<z.ZodArray<typeof persistenceSchema>>;
    jobRuntimes: z.ZodOptional<z.ZodArray<typeof jobRuntimeSchema>>;
    externalTool: z.ZodOptional<typeof externalToolSchema>;
    messaging: z.ZodOptional<typeof messagingSchema>;
    runtime: z.ZodOptional<typeof frameworkRuntimeSchema>;
    languageRuntime: z.ZodOptional<typeof languageRuntimeSchema>;
    detect: z.ZodOptional<typeof detectSchema>;
    enforcesAccess: z.ZodOptional<z.ZodArray<typeof accessActorTypeSchema>>;
    databaseLayout: z.ZodOptional<typeof databaseLayoutSchema>;
  },
  z.core.$strict
> = z
  .object({
    options: z.array(pluginOptionSchema).max(50),
    rules: z.array(pluginRuleSchema).max(500),
    dataTypes: z.array(dataTypeContributionSchema),
    typeMappings: z.record(z.string(), z.record(z.string(), typeMappingSchema)),
    // Keyed by constraint (`minLength`, `format:email`), then by selector, like typeMappings.
    constraintMappings: z.record(z.string(), z.record(z.string(), constraintMappingSchema)),
    declarationStyles: z.array(declarationStyleSchema),
    modelDeclaration: modelDeclarationSchema,
    persistence: z.array(persistenceSchema).max(10),
    jobRuntimes: z.array(jobRuntimeSchema).max(10),
    externalTool: externalToolSchema,
    messaging: messagingSchema,
    runtime: frameworkRuntimeSchema,
    languageRuntime: languageRuntimeSchema,
    detect: detectSchema,
    // The access actor types whose entries the plugin turns into a runtime check; export refuses ROLE/AUTHENTICATED entries no installed plugin enforces.
    enforcesAccess: z.array(accessActorTypeSchema).min(1).max(3),
    databaseLayout: databaseLayoutSchema,
  })
  .partial()
  .strict();

// The reading direction, for the spec-importer: how this plugin's output is recognised in foreign
// code. Only what inverting `contributes.typeMappings` cannot say — that inverse is derived.
//
// `kind` is what the declaration LOOKS like, not which language it is in: a builder chain
// (zod, valibot), a decorated property (class-validator), or a bare type annotation that is
// itself the schema (pydantic).
const recognizesSchema: z.ZodObject<
  {
    kind: z.ZodEnum<{ chain: "chain"; decorator: "decorator"; annotation: "annotation" }>;
    module: z.ZodString;
    root: z.ZodOptional<z.ZodString>;
    objectFns: z.ZodOptional<z.ZodArray<z.ZodString>>;
    namespaces: z.ZodOptional<z.ZodArray<z.ZodString>>;
    optionalMarkers: z.ZodOptional<z.ZodArray<z.ZodString>>;
    nullableMarkers: z.ZodOptional<z.ZodArray<z.ZodString>>;
    arrayMarkers: z.ZodOptional<z.ZodArray<z.ZodString>>;
    constantSuffix: z.ZodOptional<z.ZodString>;
    pipeFn: z.ZodOptional<z.ZodString>;
    dtoFactories: z.ZodOptional<z.ZodArray<z.ZodString>>;
    preferOnRead: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    alsoReads: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    formats: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{ [K in ConstraintFormat]: K }>>>;
    patternFormats: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodEnum<{ [K in ConstraintFormat]: K }>>>;
    optionKeys: z.ZodOptional<
      z.ZodObject<
        {
          required: z.ZodOptional<z.ZodString>;
          isArray: z.ZodOptional<z.ZodString>;
          type: z.ZodOptional<z.ZodString>;
        },
        z.core.$strict
      >
    >;
    refinements: z.ZodOptional<z.ZodRecord<z.ZodString, z.ZodString>>;
    unmappable: z.ZodOptional<z.ZodArray<z.ZodString>>;
  },
  z.core.$strict
> = z
  .object({
    kind: z.enum(["chain", "decorator", "annotation"]),
    module: z.string().min(1),
    root: z.string().min(1).optional(),
    objectFns: z.array(z.string()).optional(),
    namespaces: z.array(z.string()).optional(),
    optionalMarkers: z.array(z.string()).optional(),
    // Names that mean "may be null" (spec 9.27.0); one in both lists, as zod's `nullish`, means both.
    nullableMarkers: z.array(z.string()).optional(),
    arrayMarkers: z.array(z.string()).optional(),
    constantSuffix: z.string().optional(),
    // A wrapper whose first argument is the schema and whose rest refine it: valibot's `v.pipe`.
    pipeFn: z.string().optional(),
    dtoFactories: z.array(z.string()).optional(),
    preferOnRead: z.record(z.string(), z.string()).optional(),
    alsoReads: z.record(z.string(), z.string()).optional(),
    // Formats are constraints, not types (spec 9.18.0): `IsEmail` reads as STRING plus format email.
    formats: z.record(z.string(), z.enum(CONSTRAINT_FORMATS)).optional(),
    // For `decorator`: the regex argument the generator writes for a format no validator has, e.g. a bare date.
    patternFormats: z.record(z.string(), z.enum(CONSTRAINT_FORMATS)).optional(),
    // For `decorator`: keys of the decorator's options object, as `@ApiProperty({ required: false })`.
    optionKeys: z
      .object({ required: z.string().min(1), isArray: z.string().min(1), type: z.string().min(1) })
      .partial()
      .strict()
      .optional(),
    refinements: z.record(z.string(), z.string()).optional(),
    unmappable: z.array(z.string()).optional(),
  })
  .strict();

type NeedsTypes = { target: string; contributes: Partial<Record<"runtime" | "persistence" | "externalTool" | "jobRuntimes" | "messaging", unknown>> };

/** What a plugin contributes to an element of the model, and the type of that element. */
const listNeededTypes = ({ target, contributes }: NeedsTypes): [string, PluginElementType][] => [
  ...(target === "service" ? [["target: service", "service"] as [string, PluginElementType]] : []),
  ...(contributes.runtime ? [["contributes.runtime", "service"] as [string, PluginElementType]] : []),
  ...(contributes.persistence ? [["contributes.persistence", "database"] as [string, PluginElementType]] : []),
  ...(contributes.externalTool ? [["contributes.externalTool", "externalTool"] as [string, PluginElementType]] : []),
  ...(contributes.jobRuntimes ? [["contributes.jobRuntimes", "cronJob"] as [string, PluginElementType]] : []),
  ...(contributes.messaging ? [["contributes.messaging", "event"] as [string, PluginElementType]] : []),
];

export const pluginManifestV2Schema: z.ZodObject<
  {
    $schema: z.ZodOptional<z.ZodString>;
    manifestVersion: z.ZodLiteral<2>;
    id: typeof pluginId;
    version: typeof semverString;
    displayName: z.ZodString;
    description: z.ZodString;
    vendor: z.ZodString;
    category: z.ZodOptional<
      z.ZodEnum<{
        foundation: "foundation";
        framework: "framework";
        persistence: "persistence";
        validation: "validation";
        "code-quality": "code-quality";
        api: "api";
        security: "security";
        deployment: "deployment";
        networking: "networking";
        observability: "observability";
        secrets: "secrets";
        infrastructure: "infrastructure";
        messaging: "messaging";
      }>
    >;
    docsUrl: z.ZodOptional<z.ZodURL>;
    frameworkVersion: z.ZodOptional<typeof semverRange>;
    icon: z.ZodOptional<z.ZodUnion<readonly [z.ZodEnum<{ [Name in PluginIconName]: Name }>, typeof iconPathSchema]>>;
    iconDark: z.ZodOptional<typeof iconPathSchema>;
    engines: z.ZodObject<
      {
        genara: typeof semverRange;
        spec: z.ZodOptional<typeof semverRange>;
      },
      z.core.$strict
    >;
    main: typeof pathEntrySchema;
    ownedPaths: z.ZodDefault<z.ZodArray<typeof pathEntrySchema>>;
    appendPaths: z.ZodOptional<z.ZodArray<typeof pathEntrySchema>>;
    dependencies: z.ZodDefault<
      z.ZodRecord<typeof pluginId, typeof semverRange>
    >;
    extends: z.ZodDefault<z.ZodRecord<typeof pluginId, typeof semverRange>>;
    compatibleWith: z.ZodDefault<
      z.ZodRecord<typeof pluginId, typeof semverRange>
    >;
    conflictsWith: z.ZodDefault<z.ZodArray<typeof pluginId>>;
    target: z.ZodDefault<z.ZodEnum<{ project: "project"; service: "service" }>>;
    appliesTo: z.ZodDefault<z.ZodArray<z.ZodEnum<{ [Type in PluginElementType]: Type }>>>;
    contributes: z.ZodDefault<typeof contributesSchema>;
    recognizes: z.ZodOptional<typeof recognizesSchema>;
    skill: z.ZodOptional<z.ZodString>;
    migratesFrom: z.ZodOptional<z.ZodArray<z.ZodString>>;
  },
  z.core.$strict
> = z
  .object({
    // Editor support only: lets a manifest point at schema/plugin-manifest.schema.json.
    $schema: z.string().optional(),
    manifestVersion: z.literal(2),
    id: pluginId,
    version: semverString,
    displayName: z.string().trim().min(1).max(100),
    description: z.string().trim().min(1).max(500),
    vendor: z.string().trim().min(1).max(100),
    // Optional: existing manifests (and every fixture across the monorepo written before
    // 2026-09-07) predate this field. Every catalog plugin.json sets it; nothing else must.
    category: z.enum(PLUGIN_CATEGORIES).optional(),
    docsUrl: z.httpUrl().optional(),
    // What the generated project asks for; the plugin's own version says nothing about it.
    frameworkVersion: semverRange.optional(),
    // The picture the catalog, the store and every chip show. Optional: a plugin without it falls back
    // to the frontend's own table, then to a puzzle piece. A name from PLUGIN_ICONS, or a PNG in the plugin folder
    // that genara plugin publish sends along (the registry checks it: square, 128 to 1024 px, at most 100 KB).
    icon: z.union([z.enum(PLUGIN_ICONS), iconPathSchema]).optional(),
    // The PNG for a dark background; a path only, never a name.
    iconDark: iconPathSchema.optional(),
    engines: z
      .object({
        genara: semverRange,
        spec: semverRange.optional(),
      })
      .strict(),
    main: pathEntrySchema,
    ownedPaths: z.array(pathEntrySchema).max(50).default([]),
    // Only transition() may create here, never render, and nothing here is ever deleted (migrations).
    appendPaths: z.array(pathEntrySchema).max(50).optional(),
    // Hard: must be installed and runs BEFORE this plugin (Gradle apply()).
    dependencies: z.record(pluginId, semverRange).default({}),
    // Soft: absent target is fine; present target must match the range, and this plugin runs after.
    extends: z.record(pluginId, semverRange).default({}),
    // Stack-builder metadata only — no ordering effect, no runtime check.
    compatibleWith: z.record(pluginId, semverRange).default({}),
    conflictsWith: z.array(pluginId).default([]),
    target: z.enum(["project", "service"]).default("service"),
    // The types of element an installation can name; none = it serves the project as a whole.
    appliesTo: z
      .array(z.enum(PLUGIN_ELEMENT_TYPES))
      .refine((types) => new Set(types).size === types.length, "An element type appears once")
      .default([]),
    contributes: contributesSchema.default({}),
    recognizes: recognizesSchema.optional(),
    // KONZEPT §10.2: the author's promise, information only — the kernel never branches on it.
    // Optional without default, so every existing plugin.json stays byte-identical.
    // KONZEPT §10.1: the task an AI plugin carries, versioned with the artifact (Markdown).
    skill: z.string().trim().min(1).max(20000).optional(),
    // Inert since 2026-09-08 (plugin-service dropped ArtifactAlias). Accepted only because the schema is
    // .strict() and every version published before 2026-12-23 carries `migratesFrom: []`; write nothing here.
    migratesFrom: z.array(z.string()).optional(),
  })
  .strict()
  .superRefine((manifest, ctx) => {
    for (const [source, type] of listNeededTypes(manifest)) {
      if (!manifest.appliesTo.includes(type))
        ctx.addIssue({ code: "custom", path: ["appliesTo"], message: `${source} needs the element type ${type}` });
    }
    for (const key of Object.keys(manifest.extends)) {
      if (key in manifest.dependencies) {
        ctx.addIssue({
          code: "custom",
          path: ["extends", key],
          message:
            "A plugin id cannot be both a hard dependency and a soft extends target",
        });
      }
    }
    (manifest.contributes.options ?? []).forEach((option, index) => {
      if (option.kind === "serviceGroups") {
        const problem = option.default.length > option.maxGroups ? "More default groups than maxGroups" : checkServiceGroups(option.default);
        if (problem) ctx.addIssue({ code: "custom", path: ["contributes", "options", index, "default"], message: problem });
        return;
      }
      if (option.kind === "groups") {
        const result = groupListSchema(option.of, option.maxGroups).safeParse(option.default);
        const problem = option.default.length > option.maxGroups ? "More default groups than maxGroups" : result.success ? null : (result.error.issues[0]?.message ?? "The default groups do not fit what they group");
        if (problem) ctx.addIssue({ code: "custom", path: ["contributes", "options", index, "default"], message: problem });
        return;
      }
      if (option.kind !== "text" && option.kind !== "texts") return;
      try {
        compileTextPattern(option.pattern);
      } catch {
        ctx.addIssue({
          code: "custom",
          path: ["contributes", "options", index, "pattern"],
          message: "The pattern is not a valid regular expression",
        });
        return;
      }
      // Only the subset with bounded cost; checked before the default runs, so a backtracking pattern never runs here.
      const unsafe = findPatternIssue(option.pattern);
      if (unsafe) {
        ctx.addIssue({
          code: "custom",
          path: ["contributes", "options", index, "pattern"],
          message: `The pattern leaves the supported subset: ${unsafe.message}`,
        });
        return;
      }
      const defaults = typeof option.default === "string" ? [option.default] : option.default;
      if (defaults.some((value) => checkTextValue(option, value) !== null)) {
        ctx.addIssue({
          code: "custom",
          path: ["contributes", "options", index, "default"],
          message: "The default does not fit the option's own pattern and length",
        });
      }
      if (option.kind === "texts" && option.default.length > option.maxEntries) {
        ctx.addIssue({
          code: "custom",
          path: ["contributes", "options", index, "default"],
          message: "More default entries than maxEntries",
        });
      }
    });
    if (manifest.conflictsWith.includes(manifest.id)) {
      ctx.addIssue({
        code: "custom",
        path: ["conflictsWith"],
        message: "A plugin cannot conflict with itself",
      });
    }
    if (manifest.recognizes?.kind === "chain" && !manifest.recognizes.root) {
      ctx.addIssue({
        code: "custom",
        path: ["recognizes", "root"],
        message: "A chain grammar names the identifier its builders hang off (`z`, `v`)",
      });
    }
  });

export type PluginManifestV2 = z.infer<typeof pluginManifestV2Schema>;
/** What an author writes: defaults may be left out, as in plugin.json. */
export type PluginManifestInput = z.input<typeof pluginManifestV2Schema>;
export type PluginRecognizes = z.infer<typeof recognizesSchema>;
export type PluginOption = z.infer<typeof pluginOptionSchema>;
export type PluginRule = z.infer<typeof pluginRuleSchema>;

export function parseManifestV2(
  value: unknown,
): { ok: true; manifest: PluginManifestV2 } | { ok: false; errors: string[] } {
  const result = pluginManifestV2Schema.safeParse(value);
  if (result.success) return { ok: true, manifest: result.data };
  // A manifest for another major of the spec may not fit this schema: the version is the reason, not its keys.
  const range = semverRange.safeParse((value as { engines?: { spec?: unknown } } | null)?.engines?.spec);
  const enginesFit = !result.error.issues.some((issue) => issue.path[0] === "engines");
  if (enginesFit && range.success && !satisfies(SPEC_VERSION, range.data))
    return { ok: false, errors: [`needs spec ${range.data}, this version of Genara works with ${SPEC_VERSION}`] };
  return {
    ok: false,
    errors: result.error.issues.map(
      (issue) => `${issue.path.join(".") || "(root)"}: ${issue.message}`,
    ),
  };
}

/**
 * Typed manifest for `src/manifest.ts`: autocomplete and type errors while writing, the full
 * parser check on load. Returns the input unchanged, so plugin.json holds what the author wrote.
 * Deliberately not generic — a type parameter would switch off TypeScript's unknown-key check.
 */
export function defineManifest(manifest: PluginManifestInput): PluginManifestInput {
  const parsed = parseManifestV2(manifest);
  if (!parsed.ok) throw new Error(`${manifest.id || 'manifest'}: ${parsed.errors.join('; ')}`);
  return manifest;
}

export const textValueSchema = (option: { pattern: string; maxLength: number }): z.ZodType<string> =>
  z.string().superRefine((value, ctx) => {
    const problem = checkTextValue(option, value);
    if (problem) ctx.addIssue({ code: "custom", message: problem });
  });
