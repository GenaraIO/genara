import { collectDependencies } from "./dependents";
import { readLanguage } from "./frameworks";
import { appliesToType } from "./elements";
import { isInstalled } from "./presentation";
import type { Plugin, PluginCategory, PluginManifest } from "./types";

/** The filter keys, written after `#` in the search: `#lang:python`, `#fw:nestjs`, `#lib:prisma`. */
export const FACET_KEYS = ["lang", "fw", "lib"] as const;
export type FacetKey = (typeof FACET_KEYS)[number];

export type FacetFilter = { key: FacetKey; id: string };
export type FacetValue = FacetFilter & { label: string; count: number };
export type PluginFacets = Record<FacetKey, Set<string>>;
export type ProjectStack = { languages: Set<string>; frameworks: Set<string> };

const LIBRARY_CATEGORIES = new Set<PluginCategory>([
  "validation",
  "persistence",
  "messaging",
  "code-quality",
]);

const isFacetKey = (value: string): value is FacetKey => FACET_KEYS.some((key) => key === value);

const readOwnLanguage = (manifest: PluginManifest): string | undefined =>
  manifest.contributes?.runtime?.language ??
  manifest.contributes?.modelDeclaration?.language;

const isFramework = (manifest: PluginManifest) => manifest.category === "framework";

// A library is something a service's code imports: Prisma, Zod, Pydantic, Kafka, ESLint.
const isLibrary = (manifest: PluginManifest) =>
  appliesToType(manifest, "service") &&
  manifest.category !== undefined &&
  LIBRARY_CATEGORIES.has(manifest.category);

/** Per plugin: the languages, frameworks and libraries it is or builds on, through its dependencies. */
export const buildPluginFacets = (catalog: Plugin[]): Map<string, PluginFacets> => {
  const byId = new Map(catalog.map((plugin) => [plugin.manifest.id, plugin.manifest]));
  return new Map(
    catalog.map(({ manifest }) => {
      const chain = [
        manifest,
        ...[...collectDependencies(byId, manifest.id)].flatMap((id) => byId.get(id) ?? []),
      ];
      const facets: PluginFacets = {
        lang: new Set(chain.flatMap((item) => readOwnLanguage(item) ?? [])),
        fw: new Set(chain.filter(isFramework).map((item) => item.id)),
        lib: new Set(chain.filter(isLibrary).map((item) => item.id)),
      };
      return [manifest.id, facets];
    }),
  );
};

/** The label a filter value shows: the language's name, or the plugin's display name. */
export const formatFacetLabel = (filter: FacetFilter, catalog: Plugin[]): string => {
  if (filter.key === "lang") return readLanguage(filter.id).label;
  const manifest = catalog.find((plugin) => plugin.manifest.id === filter.id)?.manifest;
  return manifest?.displayName ?? filter.id;
};

/** Every value of every key among these plugins, the most common first. */
export const listFacetValues = (
  plugins: Plugin[],
  facets: Map<string, PluginFacets>,
  catalog: Plugin[],
): Record<FacetKey, FacetValue[]> => {
  const counts = {
    lang: new Map<string, number>(),
    fw: new Map<string, number>(),
    lib: new Map<string, number>(),
  };
  for (const plugin of plugins) {
    const own = facets.get(plugin.manifest.id);
    for (const key of FACET_KEYS) {
      for (const id of own?.[key] ?? []) counts[key].set(id, (counts[key].get(id) ?? 0) + 1);
    }
  }
  const toValues = (key: FacetKey): FacetValue[] =>
    [...counts[key]]
      .map(([id, count]) => ({ key, id, count, label: formatFacetLabel({ key, id }, catalog) }))
      .sort((a, b) => b.count - a.count || a.label.localeCompare(b.label));
  return { lang: toValues("lang"), fw: toValues("fw"), lib: toValues("lib") };
};

/** Within one key any picked value counts; across keys all must hold. */
export const matchesFacets = (facets: PluginFacets | undefined, filters: FacetFilter[]): boolean =>
  FACET_KEYS.every((key) => {
    const wanted = filters.filter((filter) => filter.key === key);
    return wanted.length === 0 || wanted.some((filter) => facets?.[key].has(filter.id) === true);
  });

/** The languages and frameworks the project's installed plugins bring. */
export const readProjectStack = (
  catalog: Plugin[],
  facets: Map<string, PluginFacets>,
): ProjectStack => {
  const installed = catalog.filter(isInstalled).map((plugin) => facets.get(plugin.manifest.id));
  return {
    languages: new Set(installed.flatMap((own) => [...(own?.lang ?? [])])),
    frameworks: new Set(installed.flatMap((own) => [...(own?.fw ?? [])])),
  };
};

/** The stack as filters: its languages first, then its frameworks. */
export const listStackFilters = (stack: ProjectStack): FacetFilter[] => [
  ...[...stack.languages].map((id): FacetFilter => ({ key: "lang", id })),
  ...[...stack.frameworks].map((id): FacetFilter => ({ key: "fw", id })),
];

const fitsSet = (own: Set<string>, stack: Set<string>) =>
  own.size === 0 || stack.size === 0 || [...own].some((id) => stack.has(id));

/** Installed, or nothing about it clashes with the project's languages and frameworks. */
export const worksWithStack = (
  plugin: Plugin,
  facets: PluginFacets | undefined,
  stack: ProjectStack,
): boolean =>
  isInstalled(plugin) ||
  facets === undefined ||
  (fitsSet(facets.lang, stack.languages) && fitsSet(facets.fw, stack.frameworks));

/** The trailing `#…` word the user is typing, split from the free text before it. */
export type SearchQuery = { text: string; hash?: { key?: FacetKey; term: string } };

export const parseSearchQuery = (input: string): SearchQuery => {
  // The last word when it starts with "#": "zod #lang:py" → "#lang:py"; anything before it is free text.
  const match = input.match(/(^|\s)#(\S*)$/);
  if (!match) return { text: input.trim() };
  const text = input.slice(0, match.index).trim();
  const body = match[2] ?? "";
  const colon = body.indexOf(":");
  const key = colon >= 0 ? body.slice(0, colon).toLowerCase() : "";
  if (colon >= 0 && isFacetKey(key))
    return { text, hash: { key, term: body.slice(colon + 1).toLowerCase() } };
  return { text, hash: { term: body.toLowerCase() } };
};

/** Values whose name or id holds the term, the ones that start with it first. */
export const filterFacetValues = (values: FacetValue[], term: string): FacetValue[] => {
  if (term === "") return values;
  const hits = values.filter(
    (value) => value.label.toLowerCase().includes(term) || value.id.toLowerCase().includes(term),
  );
  const startsWith = (value: FacetValue) => value.label.toLowerCase().startsWith(term);
  return [...hits.filter(startsWith), ...hits.filter((value) => !startsWith(value))];
};

/** Free text matches the name, id, description, vendor, or any language, framework or library label. */
export const matchesSearchText = (
  plugin: Plugin,
  query: string,
  facetLabels: string[],
): boolean => {
  if (query === "") return true;
  const { displayName, id, description, vendor } = plugin.manifest;
  return [displayName ?? "", id, description, vendor, ...facetLabels].some((text) =>
    text.toLowerCase().includes(query),
  );
};

export const hasFilter = (filters: FacetFilter[], filter: FacetFilter): boolean =>
  filters.some((item) => item.key === filter.key && item.id === filter.id);

export const toggleFilter = (filters: FacetFilter[], filter: FacetFilter): FacetFilter[] =>
  hasFilter(filters, filter)
    ? filters.filter((item) => item.key !== filter.key || item.id !== filter.id)
    : [...filters, filter];

const EXAMPLE_KEYS: FacetKey[] = ["lang", "lib", "fw"];

/** One value per key for the tip under the search, skipping what is already picked. */
export const pickSearchExamples = (
  values: Record<FacetKey, FacetValue[]>,
  filters: FacetFilter[],
): FacetValue[] =>
  EXAMPLE_KEYS.flatMap((key) => values[key].find((value) => !hasFilter(filters, value)) ?? []);

/** How a value is typed: `#typescript` for a language, `#lib:prisma` for the rest. */
export const formatSearchExample = (value: FacetValue): string => {
  // Splits at whitespace, so "NestJS Service" is typed as "nestjs".
  const word = value.label.toLowerCase().split(/\s+/)[0];
  return value.key === "lang" ? `#${word}` : `#${value.key}:${word}`;
};
