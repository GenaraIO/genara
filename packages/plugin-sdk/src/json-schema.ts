import { z } from 'zod';
import {
  iconPathSchema,
  pathEntrySchema,
  pluginManifestV2Schema,
  pluginId,
  semverRange,
  semverString,
} from './manifest.js';

// JSON Schema (draft-07) of the manifest for editors; `bun run json-schema` writes it, the test keeps it equal.
// `z.toJSONSchema` drops `.refine()`, so the patterns below put those checks back — lenient where
// the parser is, never stricter. `superRefine` stays parser-only.

const VERSION = String.raw`\d+\.\d+\.\d+`;
// One range part as `isValidRange` reads it: `*`, `^x.y.z`, `~x.y.z`, `[op]x[.y[.z]][.x]`.
const RANGE_PART = String.raw`(\*|[\^~]${VERSION}|(>=|<=|>|<|=)?\d+(\.\d+){0,3}(\.[xX])?)`;

export const SEMVER_PATTERN = String.raw`^\s*${VERSION}\s*$`;
export const RANGE_PATTERN = String.raw`^\s*${RANGE_PART}(\s+${RANGE_PART})*\s*$`;
export const PATH_PATTERN = String.raw`^(?!/)(?![a-zA-Z]:)(?!.*\.\.).+$`;
// A relative path to a PNG, as ICON_PATH in manifest.ts says, ending in .png.
export const ICON_PATH_PATTERN = String.raw`^(?!.*(?:^|/)\.\.?(?:/|$))[A-Za-z0-9_.-]+(?:/[A-Za-z0-9_.-]+)*\.[pP][nN][gG]$`;

export const SCHEMA_ID = 'https://genara.io/schemas/plugin-manifest-v2.json';

type JsonSchema = Record<string, unknown>;

// Hover text per field path.
const DESCRIPTIONS: Record<string, string> = {
  $schema: 'Editor support only; the parser ignores it. Point it at the SDK’s plugin-manifest.schema.json.',
  manifestVersion: 'Always 2.',
  id: 'Namespace path, e.g. genara/zod: the namespace of the address tree, then the plugin name. The genara namespace is reserved for first-party plugins.',
  version: 'SemVer x.y.z. A published version is immutable; patch must not move the output fingerprint, minor is additive, major may change the generated shape.',
  displayName: 'Shown in the stack builder.',
  description: 'One or two sentences on what the plugin generates.',
  vendor: 'Who publishes the plugin.',
  category: 'Where the stack builder lists the plugin.',
  docsUrl: 'Link to the upstream tool’s documentation.',
  frameworkVersion: 'Framework plugins only: the version of the framework the generated project asks for, as a SemVer range, e.g. ^12.0.1 for NestJS 12. The catalog shows it next to the framework’s name, since the plugin’s own version says nothing about it.',
  icon: 'The picture of the plugin in the catalog, the store and every chip: a simple-icons slug (simpleicons.org) for a brand, a lucide name (lucide.dev) for a plain symbol, or the relative path of a PNG in the plugin folder that genara publish sends along (square, 128 to 1024 px, at most 100 KB). SVG is refused. Without it the plugin shows a puzzle piece.',
  iconDark: 'The relative path of a PNG for dark backgrounds, with the same rules as an icon file; a path only, never a name.',
  engines: 'Engine ranges the plugin is built against. `spec` is the specification major the host pins.',
  'engines.genara': 'SemVer range against the host API version (GENARA_ENGINE_VERSION), e.g. ^2.0.0.',
  main: 'Entry module exporting `default { apply }` (use `definePlugin`). Relative path inside the plugin.',
  skill: 'The task an AI plugin carries, as Markdown, versioned with the artifact (KONZEPT §10.1).',
  appendPaths: 'Paths only transition(before, now) may create, such as migrations: render never writes there and a sync never deletes there. Same glob rules as ownedPaths.',
  ownedPaths: 'Every path this plugin may create, modify or delete, shared files it merges into included; enforced by the kernel. "*" matches within a segment, "**" across segments.',
  dependencies: 'HARD: the target must be in the stack and runs BEFORE this plugin. Use it for the base without which the output makes no sense.',
  extends: 'SOFT: a missing target is fine; a present one must match the range, and this plugin runs after it. "If X is installed, I adapt to it."',
  compatibleWith: 'Stack-builder information only — no ordering effect, no runtime check.',
  conflictsWith: 'Plugin ids that cannot be in the same stack.',
  target: '`service` runs once per service, `project` once per project.',
  appliesTo: 'The types of model element an installation can name: `service`, `event`, `database`, `cronJob`, `externalTool`, `field`. Absent or empty: the plugin serves the project as a whole. A plugin with `target: service` or a runtime needs `service`, one with `persistence` `database`, with `externalTool` `externalTool`, with `jobRuntimes` `cronJob`, with `messaging` `event`.',
  contributes: 'What the plugin adds beyond files: user-facing options and rules, data types, type mappings, and the model declaration it renders types with.',
  recognizes: 'Reading direction for the spec importer: how this plugin’s output is recognised in foreign code. Only what inverting `typeMappings` cannot say.',
  migratesFrom: 'Inert; accepted only so manifests published before 2026-12-23 parse. Leave it out.',
  'contributes.options': 'Settings the user can change in the stack builder. Read them from `ctx.config.options`. A boolean may name `initial`: a new installation stores it, while one without a stored value keeps `default`, so a new option leaves existing projects as they are.',
  'contributes.rules': 'Lint-style rules with a severity the user can override. Read them from `ctx.config.rules`.',
  'contributes.dataTypes': 'New data types the spec may reference, each with its mappings per selector.',
  'contributes.typeMappings': 'Extra mappings for types that already exist: `{ STRING: { "typescript+zod": { type: "z.string()" } } }`. A base type may be refined for a new selector, never overwritten.',
  'contributes.declarationStyles': 'Styles the user can pick for a data type. Each renders through `modelDeclaration`.',
  'contributes.persistence': 'What the plugin stores: a scope (relational, collection, keyvalue, vector), the name and library shown in the picker, and the `listTypes` a column may hold. The spec names no engine; installing the plugin picks it.',
  'contributes.jobRuntimes': 'How the plugin runs a job of the spec, shown in the job picker. The plugin runs the cron jobs it applies to.',
  'contributes.externalTool': 'Marks the plugin as one for an external tool: the tool it is installed on, with the endpoints (by `key`) a workflow arrow may name. The tool itself is an entry of the spec with a name and a description only.',
  'contributes.messaging': 'Marks the plugin as a broker: it writes a client into every app that sends or receives an event it applies to. `name` names the client in code (`Kafka` for `KafkaService`), `variables` are the environment variables the client reads.',
  'contributes.modelDeclaration': 'The shape of a generated model. Placeholders: {TypeName}/{typeName} in header, footer and schemaExpression; {annotations}/{name}/{type}/{optional} in fieldLine; {type} in arrayTemplate and optionalTemplate. Indentation and line breaks are literal — what you write is what is rendered.',
  'contributes.modelDeclaration.header': 'First line(s). `{TypeName}` and `{typeName}` are resolved.',
  'contributes.modelDeclaration.footer': 'Last line(s); may be empty. `{TypeName}` and `{typeName}` are resolved.',
  'contributes.modelDeclaration.fieldLine': 'One line per field, including its indentation. `{annotations}` expands to annotation lines (each ending in a line break), so put the indentation of the field itself AFTER it.',
  'contributes.modelDeclaration.emptyBody': 'Rendered instead of the fields when the type has none (e.g. `    pass`).',
  'contributes.modelDeclaration.strategy': 'Selector the type expressions live under, e.g. `zod` for `typescript+zod`. Empty = bare language types.',
  'contributes.modelDeclaration.language': 'Language profile that renders it (`typescript`, `python`). Absent = the host default, typescript.',
  'contributes.modelDeclaration.optionalMarker': 'Inserted at `{optional}` for optional fields, e.g. `?`.',
  'contributes.modelDeclaration.arrayTemplate': 'Wraps `{type}` for array fields, e.g. `z.array({type})`. Falls back to the language’s.',
  'contributes.modelDeclaration.optionalTemplate': 'Wraps `{type}` for optional fields, e.g. `{type}.optional()`.',
  'contributes.modelDeclaration.nullableTemplate': 'Wraps `{type}` for a field that may be null, e.g. `{type} | null`. Applied before the optional template.',
  'contributes.modelDeclaration.nullishTemplate': 'Replaces nullable plus optional template for a field that may be both absent and null, e.g. `{type}.nullish()`.',
  'contributes.modelDeclaration.nullableAnnotation': 'Annotation added to a required field that may be null, e.g. `ValidateIf`. An optional field gets `nullishAnnotation`, else `optionalAnnotation`.',
  'contributes.modelDeclaration.nullableAnnotationArgument': 'The argument of `nullableAnnotation`, e.g. `(_object, value) => value !== null`.',
  'contributes.modelDeclaration.aliasTemplate': 'Wraps `{type}` of a field the language renamed so it keeps its spec name on the wire; `{alias}` is that name as a string literal, e.g. `Annotated[{type}, Field(alias={alias})]`.',
  'contributes.modelDeclaration.aliasConfig': 'Line(s) that open the class body once a field is aliased, e.g. pydantic\u2019s `model_config = ConfigDict(...)`. No placeholders.',
  'contributes.modelDeclaration.annotationImport': 'Module the collected annotations are imported from, if the style uses them.',
  'contributes.modelDeclaration.arrayAnnotation': 'Annotation added to every array field, e.g. `IsArray`.',
  'contributes.modelDeclaration.optionalAnnotation': 'Annotation added to every optional field, e.g. `IsOptional`.',
  'contributes.modelDeclaration.optionalAnnotationArgument': 'The argument of `optionalAnnotation`, e.g. `(_object, value) => value !== undefined`.',
  'contributes.modelDeclaration.nullishAnnotation': 'Annotation that replaces `optionalAnnotation` on a field that may be absent and null, e.g. `IsOptional`.',
  'contributes.modelDeclaration.enumAnnotation': 'Annotation added to a field whose type is a project enum, with the enum as its argument, e.g. `IsEnum` → `@IsEnum(Status)`.',
  'contributes.modelDeclaration.kind': '`enum` for a style that declares an enum: a field of such a type is validated with `enumAnnotation`.',
  'contributes.modelDeclaration.nameCase': 'How `{name}` is written: `constant` LAST_LOGIN, `pascal` LastLogin, `snake` last_login. Absent keeps the name as typed.',
  'contributes.modelDeclaration.valueCase': 'How `{value}` is written, in the same cases; absent follows `nameCase`.',
  'contributes.modelDeclaration.validation': 'How the generated shape is validated at runtime; `none` means it is not.',
  'contributes.modelDeclaration.schemaExpression': 'For `validation: schema`: the exported symbol the validation pipe receives, may use `{typeName}`/`{TypeName}`.',
  'contributes.detect': 'How an imported repo shows this plugin: one of `dependencies` named in one of the manifest `files` (`package.json`, `requirements.txt`, `pyproject.toml`). The importer then proposes it. A framework plugin says this in `runtime.detect` instead.',
  'contributes.enforcesAccess': 'Caller types (SERVICE, ROLE, AUTHENTICATED) whose connections this plugin enforces at runtime. An export refuses a service with a role or signed-in caller unless an installed plugin on it lists them here.',
  'contributes.databaseLayout': 'Turns on the deployment graph\'s database layout (workloads[].databases, graph.databases) for the databases of these kinds that the plugin applies to.',
  'contributes.runtime': 'Framework plugins only: how the framework is detected and started, plus any default of its language it overrides. `findServiceRuntime` merges it with the language plugin\u2019s `languageRuntime`; infra plugins render from the result.',
  'contributes.runtime.language': 'Language of the generated code (`typescript`, `python`); picks the language plugin whose defaults apply.',
  'contributes.runtime.detect': 'How an imported repo shows this framework: a dependency name in one of the listed manifest files.',
  'contributes.runtime.toolchain': 'Overrides the language\u2019s toolchain. Usually left out.',
  'contributes.runtime.test': 'Replaces the language\u2019s test step as a whole: commands after install, the JUnit report path, an optional coverage regex without slashes.',
  'contributes.runtime.build': 'Optional CI build step whose artifacts the image copies. Without it the Dockerfile builds in its own builder stage.',
  'contributes.runtime.container': 'The framework\u2019s part of the Dockerfile: its own copies (added after the language\u2019s), env on top, and exactly one of entrypoint and cmd.',
  'contributes.runtime.features': 'What the framework supports, e.g. `{ "pathModels": "depends" }`; the conformance suite checks it.',
  'contributes.languageRuntime': 'Language plugins only: what every framework of the language shares \u2014 toolchain, default test step, builder stage, distroless image, env, copies and ignores.',
  'contributes.languageRuntime.toolchain': 'Image and install steps every CI job starts with. `name` names the shared install step, e.g. `bun` \u2192 `.bun-install`.',
  'contributes.languageRuntime.container': 'The container base: optional builder stage, distroless runtime image (digest-pinned), env, the copies every service needs, and what never goes into the image.',
  'recognizes.kind': 'What the declaration LOOKS like: a builder chain (zod), a decorated property (class-validator) or a bare annotation that is itself the schema (pydantic).',
  'recognizes.root': 'For `chain`: the identifier the builders hang off (`z`, `v`).',
  'recognizes.pipeFn': 'For `chain`: a wrapper whose first argument is the schema and whose rest refine it, as valibot\u2019s `v.pipe`.',
  'recognizes.nullableMarkers': 'Names that mean "may be null": `nullable`. A name in both this list and `optionalMarkers`, as `nullish`, makes a field optional and nullable.',
  'recognizes.patternFormats': 'For `decorator`: a `Matches` argument, exactly as the generator writes it, \u2192 the format it checks. class-validator has no date-only validator, so `/^[0-9]{4}-\u2026$/u` reads as `date`.',
  'recognizes.formats': 'Native name \u2192 the JSON Schema `format` a field gets besides its type: `IsEmail` \u2192 `email`, `EmailStr` \u2192 `email`. Formats are constraints, not types.',
  'recognizes.optionKeys': 'For `decorator`: keys of the options object a decorator takes. `required: false` makes the field optional, `isArray: true` a list, `type: X` or `type: [X]` names the type.',
  'recognizes.alsoReads': 'Native name \u2192 spec type for what the type mappings do not say. For `decorator`, every validator decorator and the type it means (`IsInt` \u2192 `INTEGER`).',
};

const at = (root: JsonSchema, path: string): JsonSchema | undefined => {
  let node: JsonSchema | undefined = root;
  for (const key of path.split('.')) {
    const properties = node?.properties as Record<string, JsonSchema> | undefined;
    node = properties?.[key];
    if (!node) return undefined;
  }
  return node;
};

export function pluginManifestJsonSchema(): JsonSchema {
  const schema = z.toJSONSchema(pluginManifestV2Schema, {
    target: 'draft-7',
    io: 'input',
    unrepresentable: 'any',
    override: (ctx) => {
      const json = ctx.jsonSchema as JsonSchema;
      if (ctx.zodSchema === semverString) json.pattern = SEMVER_PATTERN;
      if (ctx.zodSchema === semverRange) json.pattern = RANGE_PATTERN;
      if (ctx.zodSchema === pathEntrySchema) json.pattern = PATH_PATTERN;
      if (ctx.zodSchema === iconPathSchema) json.pattern = ICON_PATH_PATTERN;
      if (ctx.zodSchema === pluginId) json.examples = ['genara/zod'];
    },
  }) as JsonSchema;

  for (const [path, description] of Object.entries(DESCRIPTIONS)) {
    const node = at(schema, path);
    if (!node) throw new Error(`json-schema: no field at "${path}" to describe`);
    node.description = description;
  }
  // A refinement zod leaves out of the schema.
  at(schema, 'appliesTo')!.uniqueItems = true;

  return {
    $schema: 'http://json-schema.org/draft-07/schema#',
    $id: SCHEMA_ID,
    title: 'Genara plugin manifest (v2)',
    ...schema,
  };
}
