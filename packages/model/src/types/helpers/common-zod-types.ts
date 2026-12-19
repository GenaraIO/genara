import z from "zod";
import { idPattern } from "./regex-validation-patterns";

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
