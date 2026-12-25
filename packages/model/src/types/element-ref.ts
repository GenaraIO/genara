import { z } from "zod";
import { idType } from "./helpers/common-zod-types";

/** The kinds of model element a connection can end at. A service is none of them: its endpoints and functions are (13.0.0). */
export const ELEMENT_TYPES = [
  "endpoint",
  "function",
  "event",
  "cronJob",
  "database",
  "externalTool",
  "actor",
] as const;

export type ElementType = (typeof ELEMENT_TYPES)[number];

// The key of an endpoint the tool's plugin declares in its manifest: letters, digits, "-" and "_", 1-60 chars.
export const endpointKeyPattern: RegExp = /^[A-Za-z0-9][A-Za-z0-9_-]{0,59}$/;

/** One end of a connection, or the element a node of a flow shows: its kind and its id; for a tool optionally one manifest endpoint. */
export const ElementRefSchema: z.ZodObject<
  {
    type: z.ZodEnum<{
      endpoint: "endpoint";
      function: "function";
      event: "event";
      cronJob: "cronJob";
      database: "database";
      externalTool: "externalTool";
      actor: "actor";
    }>;
    id: z.ZodString;
    endpointKey: z.ZodOptional<z.ZodString>;
  },
  z.core.$strip
> = z
  .object({
    type: z.enum(ELEMENT_TYPES),
    id: idType,
    endpointKey: z
      .string()
      .regex(endpointKeyPattern, "Invalid endpoint key")
      .optional(),
  })
  .refine(
    (ref) => ref.endpointKey === undefined || ref.type === "externalTool",
    { message: "Only a tool's end names an endpoint key", path: ["endpointKey"] },
  );

export type ElementRef = z.infer<typeof ElementRefSchema>;

/** A ref as one string, `<type>:<id>[#<endpointKey>]`: the form a connection id is derived from. */
export const refKey = (ref: ElementRef): string =>
  `${ref.type}:${ref.id}${ref.endpointKey ? `#${ref.endpointKey}` : ""}`;

export const sameRef = (left: ElementRef, right: ElementRef): boolean =>
  refKey(left) === refKey(right);
