import { z } from "zod";
import type { PluginConfig } from "./config.js";
import {
  groupListSchema,
  pathEntrySchema,
  ruleSeveritySchema,
  serviceGroupListSchema,
  textValueSchema,
  type PluginManifestV2,
  type PluginOption,
  type PluginRule,
} from "./manifest.js";

const readOptions = (manifest: PluginManifestV2): PluginOption[] =>
  manifest.contributes.options ?? [];
const readRules = (manifest: PluginManifestV2): PluginRule[] =>
  manifest.contributes.rules ?? [];

export function defaultConfig(manifest: PluginManifestV2): PluginConfig {
  return {
    options: Object.fromEntries(
      readOptions(manifest).map((option) => [
        option.key,
        option.kind === "serviceGroups"
          ? option.default.map((group) => ({ name: group.name, serviceIds: [...group.serviceIds] }))
          : option.kind === "groups"
            ? option.default.map((group) => ("serviceIds" in group ? { name: group.name, serviceIds: [...group.serviceIds] } : { name: group.name, databaseIds: [...group.databaseIds] }))
            : Array.isArray(option.default)
            ? [...option.default]
            : option.default,
      ]),
    ),
    rules: Object.fromEntries(
      readRules(manifest).map((rule) => [rule.id, rule.default]),
    ),
  };
}

// Stored configs only hold what the user touched; keys the manifest lost are dropped.
export function mergeConfig(
  manifest: PluginManifestV2,
  stored: Partial<PluginConfig> | null | undefined,
): PluginConfig {
  const base = defaultConfig(manifest);
  if (!stored) return base;

  for (const option of readOptions(manifest)) {
    const value = stored.options?.[option.key];
    if (value === undefined) continue;
    if ((option.kind === "paths" || option.kind === "texts") && !Array.isArray(value)) continue;
    if (option.kind === "serviceGroups") {
      const groups = serviceGroupListSchema(option.maxGroups).safeParse(value);
      if (groups.success) base.options[option.key] = groups.data.map((group) => ({ name: group.name, serviceIds: [...group.serviceIds] }));
      continue;
    }
    if (option.kind === "groups") {
      const groups = groupListSchema(option.of, option.maxGroups).safeParse(value);
      if (groups.success) base.options[option.key] = groups.data.map((group) => ("serviceIds" in group ? { name: group.name, serviceIds: [...group.serviceIds] } : { name: group.name, databaseIds: [...group.databaseIds] }));
      continue;
    }
    // The group lists are handled above, so an array here holds strings.
    base.options[option.key] = Array.isArray(value) ? [...(value as string[])] : value;
  }

  for (const rule of readRules(manifest)) {
    const severity = stored.rules?.[rule.id];
    if (severity !== undefined) base.rules[rule.id] = severity;
  }

  return base;
}

export function configSchemaFor(manifest: PluginManifestV2): z.ZodObject<
  {
    options: z.ZodOptional<
      z.ZodObject<
        {
          [x: string]: z.ZodOptional<
            z.ZodType<
              unknown,
              unknown,
              z.core.$ZodTypeInternals<unknown, unknown>
            >
          >;
        },
        z.core.$strict
      >
    >;
    rules: z.ZodOptional<z.ZodObject<Record<string, never>, z.core.$strict>>;
  },
  z.core.$strict
> {
  const optionShape: Record<string, z.ZodTypeAny> = {};

  for (const option of readOptions(manifest)) {
    if (option.kind === "boolean") optionShape[option.key] = z.boolean();
    else if (option.kind === "number")
      optionShape[option.key] = z
        .number()
        .int()
        .min(option.min)
        .max(option.max);
    else if (option.kind === "paths")
      optionShape[option.key] = z.array(pathEntrySchema).max(option.maxEntries);
    else if (option.kind === "text")
      optionShape[option.key] = textValueSchema(option);
    else if (option.kind === "texts")
      optionShape[option.key] = z.array(textValueSchema(option)).max(option.maxEntries);
    else if (option.kind === "serviceGroups")
      optionShape[option.key] = serviceGroupListSchema(option.maxGroups);
    else if (option.kind === "groups")
      optionShape[option.key] = groupListSchema(option.of, option.maxGroups);
    else
      optionShape[option.key] = z.enum(
        option.values.map((value) => value.value) as [string, ...string[]],
      );
  }

  const ruleIds = readRules(manifest).map((rule) => rule.id);

  return z
    .object({
      options: z.object(optionShape).partial().strict(),
      rules: (ruleIds.length > 0
        ? z.object(
            Object.fromEntries(ruleIds.map((id) => [id, ruleSeveritySchema])),
          )
        : z.object({})
      )
        .partial()
        .strict(),
    })
    .partial()
    .strict();
}

