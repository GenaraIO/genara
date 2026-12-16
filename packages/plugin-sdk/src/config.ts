// The config shape a plugin reads: option values and rule severities. Shared by the manifest schema and the context.
export const RULE_SEVERITIES = ['off', 'warn', 'error'] as const;
export type RuleSeverity = (typeof RULE_SEVERITIES)[number];

/** A set of services that one app serves together; a service belongs to at most one group. */
export type ServiceGroup = { name: string; serviceIds: string[] };

/** A set of databases that live in one place, for example one SQLite file; a database belongs to at most one group. */
export type DatabaseGroup = { name: string; databaseIds: string[] };

export type OptionValue = boolean | number | string | string[] | ServiceGroup[] | DatabaseGroup[] | (ServiceGroup | DatabaseGroup)[];

export type PluginConfig = {
  options: Record<string, OptionValue>;
  rules: Record<string, RuleSeverity>;
};
