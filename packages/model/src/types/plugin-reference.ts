import { z } from "zod";
import { idPattern, versionPattern } from "./helpers/regex-validation-patterns";

// The id forms of a plugin: reverse-DNS ("genara/zod", until the namespace cut), the namespace path
// ("genara/zod", "acme/team-x/zod") and the pin at rest, a namespace id and the name ("<uuid>/zod").
// Deliberately not `idPattern`: that one forbids the dots and slashes these ids are made of, which is also
// why the plugins live in an array here instead of a record keyed by id.
export const pluginIdPattern: RegExp =
  // Alternatives: path of lowercase segments | uuid, a slash and the plugin name.
  /^(?:[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-z][a-z0-9-]*)$/;

/** The elements of the model a plugin can apply to (14.0.0); one it declares in its manifest under `appliesTo`. */
export const PLUGIN_ELEMENT_TYPES = [
  "service",
  "event",
  "database",
  "cronJob",
  "externalTool",
  "field",
] as const;

export type PluginElementType = (typeof PLUGIN_ELEMENT_TYPES)[number];

type Configuration = z.ZodRecord<z.ZodString, z.ZodUnknown>;

const configurationSchema: Configuration = z.record(
  z
    .string()
    .min(1)
    .max(100)
    .trim()
    .regex(idPattern, "Invalid configuration key format"),
  z.unknown(),
);

/** One element a plugin applies to. `configuration` goes on top of the plugin's own; for a field it is `{ type }`, the plugin's type for it. */
export const PluginElementSchema: z.ZodObject<
  {
    type: z.ZodEnum<{ [Type in PluginElementType]: Type }>;
    id: z.ZodString;
    configuration: z.ZodOptional<Configuration>;
  },
  z.core.$strict
> = z.strictObject({
  type: z.enum(PLUGIN_ELEMENT_TYPES),
  id: z
    .string()
    .trim()
    .min(1)
    .max(100)
    .regex(idPattern, "Invalid element id"),
  configuration: configurationSchema.optional(),
});

export type PluginElement = z.infer<typeof PluginElementSchema>;

// A plugin as the specification records it: WHICH plugin at WHICH version with WHICH parameters on WHICH elements,
// never the plugin's code. Strict: a key of an older version must fail, not be dropped and read as "no element".
export const PluginReferenceSchema: z.ZodObject<
  {
    id: z.ZodString;
    version: z.ZodString;
    configuration: Configuration;
    appliesTo: z.ZodArray<typeof PluginElementSchema>;
  },
  z.core.$strict
> = z.strictObject({
  id: z
    .string()
    .trim()
    .min(1, "Plugin id is required")
    .max(200, "Plugin id must be less than 200 characters")
    .regex(
      pluginIdPattern,
      "Plugin id must be a namespace path such as genara/zod",
    ),
  // Exact, never a range: a specification that re-renders to different output is not one.
  version: z
    .string()
    .trim()
    .regex(versionPattern, "Plugin version must be an exact x.y.z"),
  configuration: configurationSchema,
  // Empty means no element. A plugin that serves the project as a whole declares no element type and leaves it empty.
  appliesTo: z
    .array(PluginElementSchema)
    .refine(
      (elements) =>
        new Set(elements.map(({ type, id }) => `${type}:${id}`)).size ===
        elements.length,
      "A plugin names an element once",
    ),
});

export type PluginReference = z.infer<typeof PluginReferenceSchema>;
