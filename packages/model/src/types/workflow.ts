import { z } from "zod";
import { WorkflowConnectorSchema } from "./workflow-connector.js";
import { WorkflowElementSchema } from "./workflow-element.js";
import { namePattern, idPattern } from "./helpers/regex-validation-patterns.js";
import {
  descriptionType,
  timestampType,
  type TimestampType,
} from "./helpers/common-zod-types.js";

export const WorkflowSchema: z.ZodObject<
  {
    id: z.ZodOptional<z.ZodString>;
    projectId: z.ZodOptional<z.ZodString>;
    createdAt: TimestampType;
    updatedAt: TimestampType;
    name: z.ZodString;
    description: z.ZodOptional<z.ZodString>;
    elements: z.ZodRecord<z.ZodString, typeof WorkflowElementSchema>;
    connectors: z.ZodRecord<z.ZodString, typeof WorkflowConnectorSchema>;
  },
  z.core.$strip
> = z.object({
  id: z.string().regex(idPattern, "Invalid ID format").optional(),
  projectId: z.string().optional(),
  createdAt: timestampType,
  updatedAt: timestampType,
  name: z
    .string()
    .min(1, "Name is required")
    .max(100, "Name must be less than 100 characters")
    .trim()
    .regex(namePattern, "Name contains invalid characters"),
  description: descriptionType,
  elements: z.record(
    z
      .string()
      .min(1)
      .max(100)
      .trim()
      .regex(idPattern, "Invalid element key format"),
    WorkflowElementSchema,
  ),
  connectors: z.record(
    z
      .string()
      .min(1)
      .max(100)
      .trim()
      .regex(idPattern, "Invalid connector key format"),
    WorkflowConnectorSchema,
  ),
});

export type Workflow = z.infer<typeof WorkflowSchema>;
