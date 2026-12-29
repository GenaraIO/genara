import type { PluginContext } from '@genara-io/plugin-sdk';
import { TYPESCRIPT } from '@genara-io/plugin-sdk/declaration';

/** Where an app has the two names of its fields; genara/kafka and genara/nats look for this file. */
export const FIELD_NAMES_PATH = 'src/utils/field-names.ts';

/** Whether a rendered data type has a field that is called differently in the code than in the model. */
export function hasRenamedField(spec: PluginContext['specData'], sources: Iterable<string>): boolean {
  const names = [...new Set(Object.values(spec.fields).flatMap(({ name }) => TYPESCRIPT.renameProperty?.(name) ?? []))];
  return names.length > 0 && [...sources].some((source) => names.some((name) => source.includes(name)));
}

export const FIELD_NAMES = `import { type ArgumentMetadata, Injectable, type ValidationError, ValidationPipe } from '@nestjs/common';

// Every object has "constructor" and a few names more, so no field of a class can have them: the code adds an underscore.
// Callers, other services and events only see the name of the model.
const isTaken = (name: string): boolean => name in Object.prototype || name === 'prototype';
const toCodeName = (name: string): string => (isTaken(name) ? \`\${name}_\` : name);
export const toModelName = (name: string): string => (name.endsWith('_') && isTaken(name.slice(0, -1)) ? name.slice(0, -1) : name);

const rename = (value: unknown, change: (name: string) => string): unknown =>
  typeof value !== 'object' || value === null || Array.isArray(value) ? value : Object.fromEntries(Object.entries(value).map(([name, inner]) => [change(name), inner]));

/** For JSON.parse. */
export const toCode = (_key: string, value: unknown): unknown => rename(value, toCodeName);

/** For JSON.stringify. */
export const toModel = (_key: string, value: unknown): unknown => rename(value, toModelName);

/** Takes a query, a path and a form, which are no JSON, and says what is wrong with the names of the model. */
@Injectable()
export class FieldNamesPipe extends ValidationPipe {
  override transform(value: unknown, metadata: ArgumentMetadata): Promise<unknown> {
    return super.transform(metadata.type === 'custom' ? value : rename(value, toCodeName), metadata);
  }

  protected override flattenValidationErrors(errors: ValidationError[]): string[] {
    // A message names a field by its path: "items.0.constructor_ must be a string".
    const toModelPath = (word: string): string => word.split('.').map(toModelName).join('.');
    return super.flattenValidationErrors(errors).map((message) => message.split(' ').map(toModelPath).join(' '));
  }
}
`;
