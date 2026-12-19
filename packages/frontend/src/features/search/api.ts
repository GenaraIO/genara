import { projectAxios } from "@/api/client";
import { API_ENDPOINTS } from "@core/utils/constants";
import { searchResultsResponseSchema, type SearchResult } from "@core/schemas/search";
import { parseResponse } from "@/api/parseResponse";

export const search = async (projectId: string, query: string): Promise<SearchResult[]> => {
  const { data } = await projectAxios.get(API_ENDPOINTS.SEARCH.QUERY(projectId), {
    params: { q: query },
  });
  return parseResponse(searchResultsResponseSchema, data, "GET /search");
};
