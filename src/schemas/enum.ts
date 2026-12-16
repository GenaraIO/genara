import { z } from "zod";
import { ENUM_KINDS } from "@genara-io/sdk-spec";

export { ENUM_KINDS };

export const enumValueSchema = z.union([z.string(), z.number()]);

export const enumMemberSchema = z.object({
  name: z.string(),
  value: enumValueSchema,
  description: z.string().optional(),
});

export const enumResponseSchema = z.object({
  id: z.string(),
  name: z.string(),
  description: z.string().nullable().optional(),
  kind: z.enum(ENUM_KINDS),
  members: z.array(enumMemberSchema),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const enumBodySchema = z.object({
  name: z.string(),
  description: z.string().nullable().optional(),
  kind: z.enum(ENUM_KINDS),
  members: z.array(enumMemberSchema).min(1),
});

export type EnumKind = (typeof ENUM_KINDS)[number];
export type EnumValue = z.infer<typeof enumValueSchema>;
export type EnumMember = z.infer<typeof enumMemberSchema>;
export type EnumResponse = z.infer<typeof enumResponseSchema>;
export type EnumBody = z.infer<typeof enumBodySchema>;
