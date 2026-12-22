import z from "zod";
import { idPattern, SAFE_PATH_CHARS } from "./regex-validation-patterns";

// `.trim()` runs BEFORE the length and format checks, not after.
// zod runs checks in declaration order. A `.max()`/`.min()`/`.regex()` placed BEFORE `.trim()` checks
// a value the caller never gets stored (F-..., see
// open-libraries-project-specification-ts-src-types-helpers-common-zod-types-ts.md,
// Q9 decision 2026-08-11: breaking changes and migration allowed).
export const descriptionType: z.ZodOptional<z.ZodString> = z
  .string()
  .trim()
  .max(500, "Description must be less than 500 characters")
  .optional();

// A project says more about itself than any of its parts: its description holds twice as much, as the project service allows.
export const projectDescriptionType: z.ZodOptional<z.ZodString> = z
  .string()
  .trim()
  .max(1000, "Description must be less than 1000 characters")
  .optional();

// Control, format and bidi characters a name must not hide: the same list as the platform's project-service.
const INVISIBLE_CHARACTERS = new RegExp(
  "[\\u0000-\\u0008\\u000B\\u000C\\u000E-\\u001F\\u007F-\\u009F" +
    "\\u00AD\\u061C\\u180E\\u200B-\\u200F\\u202A-\\u202E\\u2028\\u2029" +
    "\\u2060-\\u2064\\u2066-\\u206F\\uFEFF\\uFFF9-\\uFFFB\\u{E0000}-\\u{E007F}]",
  "u",
);

/**
 * The name of a workflow, process or cron job, as the platform's create routes check it: 1-100 chars after trimming,
 * no invisible character, then SAFE_PATH_CHARS (letters of any script, digits, emoji, "_", and "-", "+", space after the first).
 */
export const displayNameType: z.ZodString = z
  .string()
  .trim()
  .min(1, "Name is required")
  .max(100, "Name must be less than 100 characters")
  .refine((value) => !INVISIBLE_CHARACTERS.test(value), "Name contains invisible characters")
  .regex(SAFE_PATH_CHARS, "Name contains invalid characters");

export const idType: z.ZodString = z
  .string()
  .trim()
  .min(1)
  .max(100)
  .regex(idPattern, "Invalid key format");

export type TimestampType = z.ZodOptional<
  z.ZodUnion<
    readonly [
      z.ZodDate,
      z.ZodPipe<z.ZodISODateTime, z.ZodTransform<Date, string>>,
    ]
  >
>;

// Strict replacement for z.coerce.date(): accepts only Date instances or
// ISO-8601 datetime strings (Z or explicit offset) — rejects epoch numbers,
// booleans and other new Date()-parseable garbage.
export const timestampType: TimestampType = z
  .union([
    z.date(),
    z.iso.datetime({ offset: true }).transform((s) => new Date(s)),
  ])
  .optional();
