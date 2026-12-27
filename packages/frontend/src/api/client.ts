import axios, { type AxiosInstance, type InternalAxiosRequestConfig } from "axios";
import { getPublicEnv, type PublicEnv } from "@/config/runtimeEnv";
import { readDevScenario } from "@/mock/scenario";

// An empty id turns `/${id}/services` into `//services`, which axios sends to https://services/.
export function assertResolvedPath(url: string | undefined): void {
  if (url?.startsWith("//")) {
    throw new Error(
      `[api] "${url}" has an empty path segment — the request would leave this origin ` +
        `(axios discards the baseURL for protocol-relative urls). Fix the caller's id.`,
    );
  }
}

// Per request (laptops cross zones), never on the server, where it would report the pod's zone.
function browserTimeZone(): string | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || undefined;
  } catch {
    return undefined;
  }
}

export type ServiceUrlKey = Extract<keyof PublicEnv, `${string}_URL`>;

const MOCK_SERVICES: Partial<Record<ServiceUrlKey, string>> = {
  PROJECT_SERVICE_URL: "project",
  PROJECT_LOCAL_URL: "project-local",
  HISTORY_SERVICE_URL: "history",
  PLUGIN_SERVICE_URL: "plugin",
  CODE_GENERATOR_URL: "generator",
};

// Dev only: with a mock state chosen in the dev dock, the in-browser mock server answers instead.
export async function applyDevDataSource(config: InternalAxiosRequestConfig, key: ServiceUrlKey) {
  if (process.env.NODE_ENV === "development") {
    const service = MOCK_SERVICES[key];
    const { readGalleryState } = await import("@/mock/galleryState");
    const pinned = readGalleryState(config);
    const scenario = pinned ?? readDevScenario();
    if (scenario && service) {
      const { buildMockAdapter } = await import("@/mock/browserTransport");
      config.adapter = buildMockAdapter(service, scenario, Boolean(pinned));
    }
  }
  return config;
}

// baseURL via interceptor, not at create time: window.__ENV__ is not set during module eval.
function serviceClient(key: ServiceUrlKey): AxiosInstance {
  const instance = axios.create({
    headers: { "Content-Type": "application/json" },
    withCredentials: true,
    // A url that merely looks absolute must not replace the baseURL (CVE-2025-27152).
    allowAbsoluteUrls: false,
  });
  instance.interceptors.request.use((config) => {
    assertResolvedPath(config.url);
    config.baseURL = getPublicEnv()[key];
    const timeZone = browserTimeZone();
    if (timeZone) config.headers.set("X-Timezone", timeZone);
    return applyDevDataSource(config, key);
  });
  return instance;
}

export const projectAxios = serviceClient("PROJECT_SERVICE_URL");

// What only a copy on this computer knows of its projects: short names and the folder for new ones.
export const projectLocalAxios = serviceClient("PROJECT_LOCAL_URL");

export const referenceAxios = serviceClient("PROJECT_SERVICE_URL");

export const historyAxios = serviceClient("HISTORY_SERVICE_URL");

export const pluginAxios = serviceClient("PLUGIN_SERVICE_URL");

// The model connection of this program: a fixed same-origin path, not a service URL from the environment.
export const modelAxios = axios.create({
  baseURL: "/api/model",
  headers: { "Content-Type": "application/json" },
  allowAbsoluteUrls: false,
});
