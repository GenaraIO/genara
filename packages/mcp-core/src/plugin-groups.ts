import * as z from "zod/v4";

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

// Arguments of update_plugin that agents put inside config by mistake.
export const PLUGIN_ARGUMENTS = ["enabled", "version", "serviceIds", "cronJobIds", "databaseIds", "toolIds", "serviceConfig"] as const;

const CONFIG_KEYS = new Set<string>(["options", "rules", ...PLUGIN_ARGUMENTS]);

export const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

// Moves bare option keys such as config.groups into config.options; options and rules given explicitly win.
export function wrapPluginOptions(config: unknown): unknown {
  if (!isRecord(config)) return config;
  const bare = Object.entries(config).filter(([key]) => !CONFIG_KEYS.has(key));
  if (!bare.length) return config;
  const kept = Object.fromEntries(Object.entries(config).filter(([key]) => CONFIG_KEYS.has(key)));
  const options = isRecord(config.options) ? config.options : {};
  return { ...kept, options: { ...Object.fromEntries(bare), ...options } };
}
