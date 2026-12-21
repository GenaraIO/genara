import axios from "axios";
import { assertResolvedPath } from "@/api/client";
import { getPublicEnv } from "@/config/runtimeEnv";
import { API_ENDPOINTS } from "@core/utils/constants";
import { apiErrorMessage } from "@/utils/apiError";

export type InstantExportOutcome =
  | { error: string; outputDir: null; fileCount: 0 }
  | { error: null; outputDir: string; fileCount: number };

export const instantAxios = axios.create({ withCredentials: true, allowAbsoluteUrls: false });
instantAxios.interceptors.request.use((config) => {
  assertResolvedPath(config.url);
  config.baseURL = getPublicEnv().CODE_GENERATOR_URL;
  return config;
});

// Renders into the project folder and answers when done, instead of a run the page polls.
export async function instantExportProject(projectId: string): Promise<InstantExportOutcome> {
  try {
    const { data } = await instantAxios.post<{ outputDir: string; fileCount: number }>(
      API_ENDPOINTS.EXPORT.INSTANT_PROJECT(projectId),
    );
    return { error: null, outputDir: data.outputDir, fileCount: data.fileCount };
  } catch (error) {
    return { error: apiErrorMessage(error, "ERR_EXPORT_FAILED"), outputDir: null, fileCount: 0 };
  }
}
