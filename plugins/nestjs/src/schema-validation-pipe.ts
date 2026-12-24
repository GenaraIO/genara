/**
 * The pipe for data types whose style is a schema, such as zod or valibot. It reads them through Standard Schema
 * (`~standard`), which both implement, so this plugin depends on no schema library.
 */
export const SCHEMA_VALIDATION_PIPE = `import {
BadRequestException,
Injectable,
PipeTransform,
} from '@nestjs/common';

type SchemaIssue = { message: string; path?: readonly (PropertyKey | { key: PropertyKey })[] };

type SchemaResult = { value: unknown; issues?: undefined } | { issues: readonly SchemaIssue[] };

type StandardSchema = {
'~standard': { validate: (value: unknown) => SchemaResult | Promise<SchemaResult> };
};

@Injectable()
export class SchemaValidationPipe implements PipeTransform {
constructor(private readonly schema: StandardSchema) {}

async transform(value: unknown): Promise<unknown> {
  const result = await this.schema['~standard'].validate(value);
  if (!result.issues) return result.value;

  const details = result.issues.map((issue) => ({
    field: (issue.path ?? []).map((part) => String(typeof part === 'object' ? part.key : part)).join('.'),
    message: issue.message,
  }));

  throw new BadRequestException(
    details.length > 0 ? details : 'Validation failed',
  );
}
}`;
