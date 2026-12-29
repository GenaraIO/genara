/**
 * The pipe for data types whose style is a schema, such as zod or valibot. It reads them through Standard Schema
 * (`~standard`), which both implement, so this plugin depends on no schema library.
 */
export const SCHEMA_VALIDATION_PIPE = `import {
type ArgumentMetadata,
BadRequestException,
Injectable,
PipeTransform,
} from '@nestjs/common';

type SchemaIssue = { message: string; path?: readonly (PropertyKey | { key: PropertyKey })[] };

type SchemaResult = { value: unknown; issues?: undefined } | { issues: readonly SchemaIssue[] };

type StandardSchema = {
'~standard': { validate: (value: unknown) => SchemaResult | Promise<SchemaResult> };
};

const isObject = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null;

/** The paths of the fields the schema does not know: it leaves them out of what it returns. */
const listUnknown = (value: unknown, read: unknown, parent: string[] = []): string[][] =>
!isObject(value) || !isObject(read) ? [] : Object.entries(value).flatMap(([key, inner]) => {
  const path = [...parent, key];
  return Object.hasOwn(read, key) ? listUnknown(inner, read[key], path) : [path];
});

const describe = (path: PropertyKey[], message: string) => ({ field: path.map(String).join('.'), message });

@Injectable()
export class SchemaValidationPipe implements PipeTransform {
constructor(private readonly schema: StandardSchema) {}

async transform(value: unknown, { type }: ArgumentMetadata): Promise<unknown> {
  const result = await this.schema['~standard'].validate(value);
  if (!result.issues) {
    // Refused as the ValidationPipe does. Answers of other services and events may hold more, so the schema itself is not strict.
    const unknown = type === 'body' || type === 'query' ? listUnknown(value, result.value) : [];
    if (unknown.length > 0) throw new BadRequestException(unknown.map((path) => describe(path, 'should not exist')));
    return result.value;
  }

  const details = result.issues.map(({ path = [], message }) => describe(path.map((part) => (typeof part === 'object' ? part.key : part)), message));

  throw new BadRequestException(
    details.length > 0 ? details : 'Validation failed',
  );
}
}`;

/** The same for an app whose model has a field such as "constructor": an answer names it as the model does. */
export const nameByModel = (pipe: string): string =>
  pipe
    .replace("from '@nestjs/common';\n", "from '@nestjs/common';\n\nimport { toModelName } from '../utils/field-names';\n")
    .replace("path.map(String).join('.')", "path.map((part) => toModelName(String(part))).join('.')");
