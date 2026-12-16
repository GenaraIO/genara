import { z } from "zod";

export const FIELD_CONSTRAINT_FORMATS = [
  "email",
  "uuid",
  "url",
  "date-time",
  "date",
  "time",
  "ipv4",
  "ipv6",
  "hostname",
] as const;

export type FieldConstraints = {
  minLength?: number;
  maxLength?: number;
  pattern?: string;
  startsWith?: string;
  endsWith?: string;
  includes?: string;
  format?: (typeof FIELD_CONSTRAINT_FORMATS)[number];
  minimum?: number;
  maximum?: number;
  exclusiveMinimum?: number;
  exclusiveMaximum?: number;
  multipleOf?: number;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
};

const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const bound = z.number().finite();

// Matches a line break (LF, CR, U+2028, U+2029): it would end the literal in the generated code.
const LINE_BREAK = /[\n\r\u2028\u2029]/;

const compiles = (pattern: string): boolean => {
  try {
    new RegExp(pattern);
    return true;
  } catch {
    return false;
  }
};

// A literal piece of text the value must start with, end with or contain; one line, as it becomes a string literal.
const textCheck = z
  .string()
  .min(1, "text must not be empty")
  .max(200, "text must be at most 200 characters")
  .refine(
    (text) => !LINE_BREAK.test(text),
    "text must not contain a line break",
  );

const pairs = [
  ["minLength", "maxLength"],
  ["minimum", "maximum"],
  ["minItems", "maxItems"],
] as const;

// JSON Schema keywords, library-neutral: a validator plugin renders them, the spec keeps them.
export const FieldConstraintsSchema: z.ZodType<FieldConstraints> = z
  .object({
    minLength: count.optional(),
    maxLength: count.optional(),
    pattern: z
      .string()
      .min(1, "pattern must not be empty")
      .max(500, "pattern must be at most 500 characters")
      .refine(
        (pattern) => !LINE_BREAK.test(pattern),
        "pattern must not contain a line break",
      )
      .refine(compiles, "pattern is not a valid regular expression")
      .optional(),
    startsWith: textCheck.optional(),
    endsWith: textCheck.optional(),
    includes: textCheck.optional(),
    format: z.enum(FIELD_CONSTRAINT_FORMATS).optional(),
    minimum: bound.optional(),
    maximum: bound.optional(),
    exclusiveMinimum: bound.optional(),
    exclusiveMaximum: bound.optional(),
    multipleOf: bound.positive().optional(),
    minItems: count.optional(),
    maxItems: count.optional(),
    uniqueItems: z.boolean().optional(),
  })
  .superRefine((constraints, ctx) => {
    for (const [low, high] of pairs) {
      const min = constraints[low];
      const max = constraints[high];
      if (min !== undefined && max !== undefined && min > max) {
        ctx.addIssue({
          code: "custom",
          path: [low],
          message: `${low} must not exceed ${high}`,
        });
      }
    }
  });
