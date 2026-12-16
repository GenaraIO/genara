import { z } from "zod";

export const EventTypeSchema: z.ZodEnum<{
  start: "start";
  end: "end";
  intermediate: "intermediate";
}> = z.enum(["start", "end", "intermediate"]);

export type EventType = z.infer<typeof EventTypeSchema>;
