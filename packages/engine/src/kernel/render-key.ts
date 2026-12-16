import { sha256 } from '@genara-io/plugin-sdk';

/** JSON with object keys sorted at every depth, so equal values always print the same. */
export function canonicalJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map((entry) => canonicalJson(entry ?? null)).join(',')}]`;
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonicalJson(entry)}`).join(',')}}`;
  }
  return JSON.stringify(value);
}

export type RenderKeyInput = {
  /** The spec carries every plugin pin, so it alone fixes which code runs. */
  spec: unknown;
  /** The services the render is scoped to; absent means all of them. */
  serviceIds?: string[];
  /** The renderer's own version: a kernel fix must not be served a tree an older kernel made. */
  renderer: string;
};

/** The cache key of a render: identical inputs, identical tree, because every plugin is deterministic. */
export const renderKey = ({ spec, serviceIds, renderer }: RenderKeyInput): string =>
  sha256(canonicalJson({ renderer, serviceIds: serviceIds ? [...new Set(serviceIds)].sort() : null, spec }));
