import { z } from "zod";

export const RULE_SEVERITIES = ["off", "warn", "error"] as const;
export const ruleSeveritySchema = z.enum(RULE_SEVERITIES, { error: "ERR_PLUGIN_CONFIG_INVALID" });
export type RuleSeverity = z.infer<typeof ruleSeveritySchema>;

// A group name becomes a folder name: a lowercase letter first, then lowercase letters, digits and dashes, 1-40 chars.
const GROUP_NAME = /^[a-z][a-z0-9-]{0,39}$/;

// An option of kind serviceGroups, such as `groups` of genara/nestjs: services that share one app.
export const serviceGroupsSchema = z
  .array(z.object({ name: z.string().regex(GROUP_NAME), serviceIds: z.array(z.string().min(1)).min(1).max(200) }).strict())
  .max(20);

// An option of kind groups with of "databases", such as `groups` of genara/sqlite: databases that share one file.
export const databaseGroupsSchema = z
  .array(z.object({ name: z.string().regex(GROUP_NAME), databaseIds: z.array(z.string().min(1)).min(1).max(200) }).strict())
  .max(20);

export const pluginOptionValueSchema = z.union(
  [
    z.boolean(),
    z.number(),
    z.string(),
    z.array(z.string().min(1, "ERR_PLUGIN_CONFIG_INVALID")).max(100, "ERR_PLUGIN_CONFIG_INVALID"),
    serviceGroupsSchema,
    databaseGroupsSchema,
  ],
  { error: "ERR_PLUGIN_CONFIG_INVALID" },
);

export const pluginConfigSchema = z
  .object({
    options: z.record(z.string().min(1, "ERR_PLUGIN_CONFIG_INVALID"), pluginOptionValueSchema),
    rules: z.record(z.string().min(1, "ERR_PLUGIN_CONFIG_INVALID"), ruleSeveritySchema),
  })
  .partial()
  .strict();

export const semverSchema = z
  .string()
  .trim()
  .regex(/^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)$/, "ERR_PLUGIN_VERSION_INVALID");

export const updatePluginSchema = z
  .object({
    // The old switch: false removes the plugin, true says nothing new. Older clients still send it.
    enabled: z.boolean("ERR_PLUGIN_CONFIG_INVALID").optional(),
    version: semverSchema.optional(),
    serviceIds: z
      .array(z.string().min(1, "ERR_PLUGIN_SERVICE_SCOPE_INVALID"))
      .max(200, "ERR_PLUGIN_SERVICE_SCOPE_INVALID")
      .optional(),
    cronJobIds: z
      .array(z.string().min(1, "ERR_PLUGIN_CRON_JOB_SCOPE_INVALID"))
      .max(200, "ERR_PLUGIN_CRON_JOB_SCOPE_INVALID")
      .optional(),
    databaseIds: z
      .array(z.string().min(1, "ERR_PLUGIN_DATABASE_SCOPE_INVALID"))
      .max(200, "ERR_PLUGIN_DATABASE_SCOPE_INVALID")
      .optional(),
    toolIds: z
      .array(z.string().min(1, "ERR_PLUGIN_TOOL_SCOPE_INVALID"))
      .max(200, "ERR_PLUGIN_TOOL_SCOPE_INVALID")
      .optional(),
    config: pluginConfigSchema.optional(),
    // Keyed by service id; each entry replaces that service's override, an empty one clears it.
    serviceConfig: z.record(z.string().min(1, "ERR_PLUGIN_SERVICE_SCOPE_INVALID"), pluginConfigSchema).optional(),
    // Only with `enabled: false`: what happens to each plugin that builds on this one.
    alsoDisable: z.array(z.string().min(1, "ERR_PLUGIN_CONFIG_INVALID")).max(200, "ERR_PLUGIN_CONFIG_INVALID").optional(),
    keep: z.array(z.string().min(1, "ERR_PLUGIN_CONFIG_INVALID")).max(200, "ERR_PLUGIN_CONFIG_INVALID").optional(),
  })
  .strict();

// The plugins that build on the removed one and stay all the same.
export const removePluginQuerySchema = z.object({ keep: z.array(z.string().min(1)).max(200) });

export type PluginOptionValue = z.infer<typeof pluginOptionValueSchema>;
export type PluginConfigPatch = z.infer<typeof pluginConfigSchema>;
export type UpdatePluginRequest = z.infer<typeof updatePluginSchema>;
