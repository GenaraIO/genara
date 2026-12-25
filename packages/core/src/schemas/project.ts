import { ARCHITECTURES, PROJECT_TEMPLATES } from "../utils/constants";
import { boundedSafeString } from "../utils/sanitize-helper";
import { descriptionSchema, nameSchema } from "./common";
import { z } from "zod";

// Mirrors project-service's PROJECT_DESCRIPTION_MAX; every other description stays at 500.
export const PROJECT_DESCRIPTION_MAX = 1000;

const architectureValues = ARCHITECTURES.map((arch) => arch.id);
const templateValues = PROJECT_TEMPLATES.map((template) => template.id);

export const projectSchema = z
  .object({
    name: nameSchema(200, "ERR_PROJECT_NAME_REQUIRED", "ERR_PROJECT_NAME_TOO_LONG"),
    slug: boundedSafeString({
      injectionType: "slug",
      max: 200,
      requiredCode: "ERR_CLIENT_SLUG_REQUIRED",
      tooLongCode: "ERR_CLIENT_SLUG_TOO_LONG",
      invalidCode: "ERR_CLIENT_SLUG_INVALID_CHARACTERS",
    }),
    description: descriptionSchema(PROJECT_DESCRIPTION_MAX, "ERR_PROJECT_DESCRIPTION_TOO_LONG"),
    architecture: z.enum(architectureValues, { error: "ERR_PROJECT_ARCHITECTURE_INVALID" }),
    template: z.enum(templateValues, { error: "ERR_PROJECT_TEMPLATE_INVALID" }),
    // Where the project's files go; empty means the default folder (<projects root>/<slug>).
    folder: z.string().max(1000, { error: "ERR_PROJECT_FOLDER_TOO_LONG" }).optional(),
  })
  .strict();

export const projectDefaultsSchema = z.looseObject({ folderRoot: z.string() });

export type CreateProjectInput = z.infer<typeof projectSchema>;


// No template or architecture: the import brings its own specification.
export const importIdentitySchema = z
  .object({
    name: nameSchema(200, "ERR_PROJECT_NAME_REQUIRED", "ERR_PROJECT_NAME_TOO_LONG"),
    slug: boundedSafeString({
      injectionType: "slug",
      max: 200,
      requiredCode: "ERR_CLIENT_SLUG_REQUIRED",
      tooLongCode: "ERR_CLIENT_SLUG_TOO_LONG",
      invalidCode: "ERR_CLIENT_SLUG_INVALID_CHARACTERS",
    }),
    description: descriptionSchema(PROJECT_DESCRIPTION_MAX, "ERR_PROJECT_DESCRIPTION_TOO_LONG"),
  })
  .strict();

export type ImportIdentityInput = z.infer<typeof importIdentitySchema>;

// The slug has its own route and schema, not the project update.
export const projectSlugSchema = importIdentitySchema.pick({ slug: true });

export const PROJECT_TAG_MAX_LENGTH = 30;
export const PROJECT_TAGS_MAX = 10;

// Mirrors project-service's projectTagsSchema: lowercase words joined by single dashes.
const TAG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const projectTagSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1, "ERR_CLIENT_PROJECT_TAG_INVALID")
  .max(PROJECT_TAG_MAX_LENGTH, "ERR_TAG_TOO_LONG")
  .regex(TAG_PATTERN, "ERR_CLIENT_PROJECT_TAG_INVALID");

export const projectTagsSchema = z.object({
  tags: z.array(projectTagSchema).max(PROJECT_TAGS_MAX, "ERR_MAX_TAGS_EXCEEDED"),
});

export const projectUpdateSchema = importIdentitySchema
  .omit({ slug: true })
  .extend(projectTagsSchema.shape)
  .partial();

export type ProjectUpdateInput = z.infer<typeof projectUpdateSchema>;

export const slugAvailabilitySchema = z.object({ available: z.boolean() });

// Loose: a new backend field must neither fail a read nor be silently stripped.
export const projectResponseSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullish(),
  architecture: z.string(),
  folder: z.string().optional(),
  tags: z.array(z.string()).optional(),
  // Only the list carries these four.
  serviceCount: z.number().optional(),
  endpointCount: z.number().optional(),
  pluginIds: z.array(z.string()).optional(),
  createdAt: z.string(),
  updatedAt: z.string(),
});

export const findProjectsResponseSchema = z.looseObject({
  data: z.array(projectResponseSchema),
  // Over every project the caller can open, not just the filtered page.
  facets: z.looseObject({ tags: z.array(z.string()), pluginIds: z.array(z.string()) }).optional(),
  total: z.number(),
  page: z.number(),
  limit: z.number(),
});

export const projectBySlugSchema = z.looseObject({
  projectId: z.string(),
  slug: z.string(),
});

export const DUPLICATE_VARIABLE_MODES = ["none", "keys", "values"] as const;

// The specification always comes along, connections included; these are the parts a copy may leave behind.
export const duplicateProjectSchema = projectSchema
  .pick({ name: true, slug: true, description: true })
  .extend({
    flows: z.boolean(),
    variables: z.enum(DUPLICATE_VARIABLE_MODES),
    repository: z.boolean(),
  })
  .strict();

export type DuplicateProjectInput = z.infer<typeof duplicateProjectSchema>;

export const duplicateProjectResponseSchema = projectResponseSchema;

// Loose and open: a note code this build does not know yet is shown by its code, not dropped.
// Only `code` is certain; a future note need not be about a table.
export const importNoteSchema = z.looseObject({
  code: z.string(),
  database: z.string().optional(),
  table: z.string().optional(),
  column: z.string().optional(),
  type: z.string().optional(),
  columns: z.array(z.string()).optional(),
  targetTable: z.string().optional(),
  kind: z.string().optional(),
  name: z.string().optional(),
  what: z.string().optional(),
  missing: z.string().optional(),
});

export type ImportNote = z.infer<typeof importNoteSchema>;

export const importProjectResponseSchema = projectResponseSchema.extend({
  notes: z.array(importNoteSchema).default([]),
});

export type ImportedProject = z.infer<typeof importProjectResponseSchema>;

export const trashedProjectSchema = z.looseObject({
  id: z.string(),
  name: z.string(),
  slug: z.string(),
  description: z.string().nullish(),
  architecture: z.string(),
  deletedAt: z.string(),
  purgeAt: z.string(),
});

export const trashResponseSchema = z.array(trashedProjectSchema);
