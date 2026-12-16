import { z } from "zod";

export const WorkflowPositionSchema: z.ZodObject<{
  x: z.ZodNumber;
  y: z.ZodNumber;
}> = z.object({
  x: z.number(),
  y: z.number(),
});

export type WorkflowPosition = z.infer<typeof WorkflowPositionSchema>;
