/**
 * Placeholders land in code position, so the set of helpers is a closed list rather than an
 * expression language. Anything a plugin writes that is not in here stays literal and is
 * reported — silently dropping it would ship `{typo}` into a generated file.
 */

export type Scope = Record<string, string | number | boolean | undefined>;

const upperFirst = (value: string): string =>
  value.charAt(0).toUpperCase() + value.slice(1);

const words = (value: string): string[] =>
  value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .split(/[\s_\-.]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());

// Deliberately naive: only the regular English cases plus the handful that actually show up in
// entity names. A real inflector is a dependency and a source of surprises.
const plural = (value: string): string => {
  if (/(s|x|z|ch|sh)$/i.test(value)) return `${value}es`;
  if (/[^aeiou]y$/i.test(value)) return `${value.slice(0, -1)}ies`;
  return `${value}s`;
};

export const HELPERS = {
  camel: (v: string): string =>
    words(v)
      .map((w, i) => (i === 0 ? w : upperFirst(w)))
      .join(""),
  pascal: (v: string): string => words(v).map(upperFirst).join(""),
  kebab: (v: string): string => words(v).join("-"),
  snake: (v: string): string => words(v).join("_"),
  constant: (v: string): string => words(v).join("_").toUpperCase(),
  lower: (v: string): string => v.toLowerCase(),
  upper: (v: string): string => v.toUpperCase(),
  plural: (v: string): string => plural(v),
  singular: (v: string): string =>
    /ies$/i.test(v)
      ? `${v.slice(0, -3)}y`
      : /(ses|xes|zes|ches|shes)$/i.test(v)
        ? v.slice(0, -2)
        : /s$/i.test(v)
          ? v.slice(0, -1)
          : v,
} as const;

export type HelperName = keyof typeof HELPERS;

export const HELPER_NAMES = Object.keys(HELPERS) as HelperName[];

const TOKEN = /\{([a-zA-Z0-9_.]+)((?:\|[a-zA-Z]+)*)\}/g;

// Anything in braces that the token pattern did not accept. Without this a typo like
// `{name|kebap}` or `{na me}` would survive into the generated file as literal text.
const ANY_BRACE = /\{[^{}\n]{1,60}\}/g;

export type FillResult = { text: string; unresolved: string[] };

/**
 * `{field}`, `{field|helper}` and chained helpers `{field|kebab|plural}`, applied left to right.
 * An unknown key or helper is left as written and collected; the caller decides whether that is
 * a warning or an abort.
 */
export function fill(template: string, scope: Scope): FillResult {
  const unresolved: string[] = [];

  const text = template.replace(TOKEN, (match, key: string, chain: string) => {
    const raw = scope[key];
    if (raw === undefined) {
      unresolved.push(match);
      return match;
    }

    const helpers = chain.split("|").filter(Boolean);
    let value = String(raw);

    for (const helper of helpers) {
      if (!(helper in HELPERS)) {
        unresolved.push(match);
        return match;
      }
      value = HELPERS[helper as HelperName](value);
    }

    return value;
  });

  for (const leftover of text.match(ANY_BRACE) ?? []) {
    // Object and block braces in generated code are not placeholders; a placeholder has no
    // spaces and no punctuation beyond the pipe.
    if (
      /^\{[a-zA-Z0-9_.|]+\}$/.test(leftover) &&
      !unresolved.includes(leftover)
    ) {
      unresolved.push(leftover);
    }
  }

  return { text, unresolved };
}

/** Same as `fill`, but an unresolved token is an error — used wherever output must be complete. */
export function fillStrict(template: string, scope: Scope): string {
  const { text, unresolved } = fill(template, scope);
  if (unresolved.length > 0) {
    throw new Error(
      `unresolved placeholder(s) ${unresolved.join(", ")} — known helpers: ${HELPER_NAMES.join(", ")}`,
    );
  }
  return text;
}
