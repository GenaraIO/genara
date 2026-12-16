import { Axios, type AxiosRequestConfig, type InternalAxiosRequestConfig } from "axios";
import type { MockScenario } from "@/mock/scenario";

type StampedConfig = AxiosRequestConfig & { galleryState?: MockScenario };

let current: MockScenario | null = null;
let patched = false;

// A gallery cell runs its reads inside this; every request they start synchronously carries the cell's state.
export function runInGalleryState<T>(state: MockScenario, read: () => T): T {
  const previous = current;
  current = state;
  try {
    return read();
  } finally {
    current = previous;
  }
}

type RequestEntry = (this: Axios, configOrUrl: string | StampedConfig, config?: StampedConfig) => unknown;

// Axios runs interceptors asynchronously, so the state is stamped where the request starts. That is the
// internal _request: instance.get() and the bound instance.request() both reach it synchronously.
export function stampGalleryRequests() {
  if (patched) return;
  patched = true;
  const prototype = Axios.prototype as unknown as { _request: RequestEntry };
  const start = prototype._request;
  prototype._request = function stampedRequest(configOrUrl, config) {
    if (current) {
      if (typeof configOrUrl === "string") config = { ...config, galleryState: current };
      else configOrUrl = { ...configOrUrl, galleryState: current };
    }
    return start.call(this, configOrUrl, config);
  };
}

export const readGalleryState = (config: InternalAxiosRequestConfig): MockScenario | undefined =>
  (config as InternalAxiosRequestConfig & { galleryState?: MockScenario }).galleryState;
