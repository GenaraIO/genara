import { z } from 'zod';
import { ProjectSpecificationSchema } from '@genara-io/model';
import { CliError } from '../../../packages/core/src/errors';

type JsonSchema = Record<string, unknown>;

// A camelCase key of the specification as a noun of `genara model`: an upper-case letter becomes a dash and its lower case.
const toNoun = (key: string): string => key.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`);

const SHAPE = ProjectSpecificationSchema.shape as Record<string, z.ZodType>;

/** The parts of the specification that hold entries, named as `genara model` names its nouns: dataTypes is data-types. */
export function listSpecParts(): string[] {
  return Object.keys(SHAPE).filter((key) => z.toJSONSchema(SHAPE[key]!, { unrepresentable: 'any', io: 'input' }).type === 'object').map(toNoun);
}

// A timestamp's pattern is a long regular expression that says no more than its format date-time.
function dropDatePatterns(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(dropDatePatterns);
  if (typeof value !== 'object' || value === null) return value;
  const entries = Object.entries(value).filter(([key]) => !(key === 'pattern' && (value as JsonSchema).format === 'date-time'));
  return Object.fromEntries(entries.map(([key, inner]) => [key, dropDatePatterns(inner)]));
}

/** The part name of the whole specification file. */
export const WHOLE = 'spec';

// Allow-list keys and ids are `<endpoint>~<actorType>~<actorRef>`, as the platform writes them; the id rule of the library has no '~'.
function openAllowListKeys(schema: JsonSchema): JsonSchema {
  const properties = schema.properties as Record<string, JsonSchema> | undefined;
  const allowList = properties?.accessControlAllowList;
  if (!allowList) return schema;
  const { propertyNames: _names, ...open } = allowList;
  const entry = open.additionalProperties as { properties?: Record<string, JsonSchema> } | undefined;
  const { pattern: _pattern, ...id } = entry?.properties?.id ?? {};
  const openEntry = entry?.properties ? { ...entry, properties: { ...entry.properties, id } } : entry;
  return { ...schema, properties: { ...properties, accessControlAllowList: { ...open, additionalProperties: openEntry } } };
}

/**
 * The JSON Schema of one part of the specification, from the spec library's own zod schema. A part keyed by id (services,
 * tables …) answers the schema of one entry, which is what one create command makes.
 */
export function buildPartSchema(part: string): JsonSchema {
  if (part === WHOLE) return { title: 'the specification', ...openAllowListKeys(dropDatePatterns(z.toJSONSchema(ProjectSpecificationSchema, { unrepresentable: 'any', io: 'input' })) as JsonSchema) };
  const key = Object.keys(SHAPE).find((name) => name === part || toNoun(name) === part);
  if (!key) throw new CliError('usage', `the specification has no part ${part}`, `Name one of: ${[WHOLE, ...listSpecParts()].join(', ')}.`);
  const raw = dropDatePatterns(z.toJSONSchema(SHAPE[key]!, { unrepresentable: 'any', io: 'input' })) as JsonSchema;
  const schema = key === 'accessControlAllowList' ? (openAllowListKeys({ properties: { accessControlAllowList: raw } }).properties as JsonSchema).accessControlAllowList as JsonSchema : raw;
  const entry = typeof schema.additionalProperties === 'object' ? (schema.additionalProperties as JsonSchema) : null;
  return { title: entry ? `one entry of ${toNoun(key)}` : toNoun(key), ...(entry ?? schema) };
}

/** `genara model schema [part]`: the parts, one per line, or the JSON Schema of one part. */
export function runSchema(part: string | undefined, json: boolean): void {
  if (part) {
    console.log(JSON.stringify(buildPartSchema(part), null, 2));
    return;
  }
  const parts = [WHOLE, ...listSpecParts()];
  console.log(json ? JSON.stringify(parts) : [...parts, '', 'genara model schema <part> prints the JSON Schema of one part; spec is the whole file.'].join('\n'));
}
