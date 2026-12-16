import { AxiosInstance, AxiosRequestConfig, Method } from "axios";

export type ApiResult<T> = [error: Error, data: undefined] | [error: undefined, data: T];

const METHODS_WITH_BODY = new Set<Method>(["post", "put", "patch", "delete"]);

export async function request<T>(
  client: AxiosInstance,
  method: Method,
  endpoint: string,
  opts?: {
    data?: unknown;
    config?: AxiosRequestConfig;
  }
): Promise<ApiResult<T>> {
  const hasBody = METHODS_WITH_BODY.has(method.toLowerCase() as Method);

  try {
    const response = await client.request<T>({
      url: endpoint,
      method,
      ...(hasBody && opts?.data !== undefined ? { data: opts.data } : {}),
      ...opts?.config,
    });
    return [undefined, response.data];
  } catch (error) {
    return [error instanceof Error ? error : new Error(String(error)), undefined];
  }
}

export const axiosWrapper = {
  get: <T>(c: AxiosInstance, url: string, config?: AxiosRequestConfig) =>
    request<T>(c, "get", url, { config }),
  post: <T>(c: AxiosInstance, url: string, data?: unknown, config?: AxiosRequestConfig) =>
    request<T>(c, "post", url, { data, config }),
  put: <T>(c: AxiosInstance, url: string, data?: unknown, config?: AxiosRequestConfig) =>
    request<T>(c, "put", url, { data, config }),
  patch: <T>(c: AxiosInstance, url: string, data?: unknown, config?: AxiosRequestConfig) =>
    request<T>(c, "patch", url, { data, config }),
  delete: <T>(c: AxiosInstance, url: string, config?: AxiosRequestConfig) =>
    request<T>(c, "delete", url, { config }),
};
