import { z } from "zod";
import { idPattern, versionPattern } from "./helpers/regex-validation-patterns";

// The id forms of a plugin: reverse-DNS ("io.genara.zod", until the namespace cut), the namespace path
// ("genara/zod", "acme/team-x/zod") and the pin at rest, a namespace id and the name ("<uuid>/zod").
// Deliberately not `idPattern`: that one forbids the dots and slashes these ids are made of, which is also
// why the plugins live in an array here instead of a record keyed by id.
export const pluginIdPattern: RegExp =
  // Alternatives: path of lowercase segments | uuid, a slash and the plugin name.
  /^(?:[a-z][a-z0-9-]*(?:\/[a-z][a-z0-9-]*)+|[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\/[a-z][a-z0-9-]*)$/;

// A plugin as the specification records it: WHICH plugin at WHICH version with WHICH parameters,
// never the plugin's code. The generator resolves the reference against the registry; the spec
// only has to say what a re-render must reproduce -- which is why it belongs in the hash.
export const PluginReferenceSchema: z.ZodObject<{
  id: z.ZodString;
  version: z.ZodString;
  enabled: z.ZodBoolean;
  configuration: z.ZodRecord<z.ZodString, z.ZodUnknown>;
  serviceIds: z.ZodArray<z.ZodString>;
  serviceConfiguration: z.ZodOptional<
    z.ZodRecord<z.ZodString, z.ZodRecord<z.ZodString, z.ZodUnknown>>
  >;
  databaseIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
  refinements: z.ZodOptional<
    z.ZodArray<
      z.ZodObject<{ fieldId: z.ZodString; type: z.ZodString }, z.core.$strip>
    >
  >;
  cronJobIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
  toolIds: z.ZodOptional<z.ZodArray<z.ZodString>>;
}> = z.object({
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
  enabled: z.boolean(),
  configuration: z.record(
    z
      .string()
      .min(1)
      .max(100)
      .trim()
      .regex(idPattern, "Invalid configuration key format"),
    z.unknown(),
  ),
  // Empty means every service in the project, the same convention the installation row uses.
  serviceIds: z.array(
    z.string().trim().min(1).max(100).regex(idPattern, "Invalid service id"),
  ),
  // Per-service overrides on top of `configuration`, keyed by service id (9.1.0). Optional, not
  // defaulted, for the same reason `plugins` itself is.
  serviceConfiguration: z
    .record(
      z.string().trim().min(1).max(100).regex(idPattern, "Invalid service id"),
      z.record(
        z
          .string()
          .min(1)
          .max(100)
          .trim()
          .regex(idPattern, "Invalid configuration key format"),
        z.unknown(),
      ),
    )
    .optional(),
  // Which databases a persistence plugin serves (9.10.0). Absent or empty means every database of its kind, like `serviceIds`.
  databaseIds: z
    .array(
      z.string().trim().min(1).max(100).regex(idPattern, "Invalid database id"),
    )
    .optional(),
  // Fields this plugin refines (9.11.0): the field stores its base type, `type` is the plugin's own type id.
  refinements: z
    .array(
      z.object({
        fieldId: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .regex(idPattern, "Invalid field id"),
        type: z
          .string()
          .trim()
          .min(1)
          .max(100)
          .regex(idPattern, "Invalid data type id format"),
      }),
    )
    .optional(),
  // Which cron jobs a plugin runs (`jobIds` from 9.12.0 to 9.28.0). Absent or empty means every cron job that no other installation claims, like `databaseIds`.
  cronJobIds: z
    .array(
      z.string().trim().min(1).max(100).regex(idPattern, "Invalid cron job id"),
    )
    .optional(),
  // Which external tools a plugin is installed on (9.17.0). Absent or empty means none.
  toolIds: z
    .array(
      z.string().trim().min(1).max(100).regex(idPattern, "Invalid tool id"),
    )
    .optional(),
});

export type PluginReference = z.infer<typeof PluginReferenceSchema>;
