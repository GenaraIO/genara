import { z } from "zod";

export const searchResultTypeSchema = z.enum([
  "service",
  "endpoint",
  "data-type",
  "variable",
  "flow",
  "event",
  "function",
  "actor",
  "workload",
]);

export const searchResultSchema = z.object({
  type: searchResultTypeSchema,
  id: z.string(),
  title: z.string(),
  subtitle: z.string().optional(),
  serviceId: z.string().optional(),
});

export const searchResultsResponseSchema = z.array(searchResultSchema);

export type SearchResultType = z.infer<typeof searchResultTypeSchema>;
export type SearchResult = z.infer<typeof searchResultSchema>;
