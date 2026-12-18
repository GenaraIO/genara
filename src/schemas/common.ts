import { z } from "zod";
import type { ErrorCode } from "./error-code";
import { boundedSafeString, freeTextSchema } from "../utils/sanitize-helper";

// Every schema `message` is an ERR_* code; wording is resolved in zodFieldErrors/apiErrorMessage.
export const nameSchema = (max: number, requiredCode: ErrorCode, tooLongCode: ErrorCode) =>
  boundedSafeString({ injectionType: "path", max, requiredCode, tooLongCode });

// Rejected rather than mangled, mirroring the backend's freeTextSchema.
export const descriptionSchema = (
  max = 500,
  tooLongCode: ErrorCode = "ERR_CLIENT_DESCRIPTION_TOO_LONG",
) => freeTextSchema(max, tooLongCode).optional();

export const optionalIdSchema = () => z.string().optional();

// Mirrors the project-service RestoreDto; used by every entity module.
export const restoreVersionSchema = z
  .object({
    version: z
      .number("ERR_HISTORY_VERSION_INVALID")
      .int("ERR_HISTORY_VERSION_INVALID")
      .min(1, "ERR_HISTORY_VERSION_INVALID"),
  })
  .strict();

export type RestoreVersionRequest = z.infer<typeof restoreVersionSchema>;
