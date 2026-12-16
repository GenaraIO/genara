/**
 * The vocabulary a plugin may express. Deliberately total: every loop runs over a finite set
 * taken from the spec, there is no recursion and no user-defined function, so rendering
 * terminates by construction and the set of written paths is knowable without executing
 * anything. Turing-completeness belongs to a provider, not here.
 */

import type { Scope } from './placeholders.js';

export type Comparable = string | number | boolean;

/** `{ "field.isRequired": true }` — every entry must match. */
export type Condition = Record<string, Comparable | { in: Comparable[] } | { not: Comparable }>;

export type ContentNode =
  | string
  | { kind: 'text'; value: string }
  | { kind: 'lines'; fromOption: string; fallback?: string[] }
  | { kind: 'json-object'; fromOptions: string[]; prefix?: string; suffix?: string }
  /** Repeats `body` over a spec collection; `join` sits between the rendered items. */
  | {
      kind: 'forEach';
      over: IterableSource;
      as?: string;
      when?: Condition;
      body: ContentNode;
      join?: string;
      empty?: ContentNode;
    }
  /** Picks the first branch whose condition holds. */
  | { kind: 'when'; cases: { condition: Condition; then: ContentNode }[]; otherwise?: ContentNode }
  /** Calls a named sub-template with parameters. Not recursive — depth is checked at render. */
  | { kind: 'use'; template: string; with?: Record<string, string> }
  /** Indents every non-empty line of the result. Generated code nests; authors should not have
   *  to count spaces across a `forEach` boundary to make it line up. */
  | { kind: 'indent'; by: number; body: ContentNode }
  | { kind: 'concat'; parts: ContentNode[] };

export type IterableSource =
  | 'dataType'
  | 'field'
  | 'endpoint'
  | 'service'
  | 'enabledPlugin'
  | 'requiredField'
  | 'optionalField';

export type SubTemplate = { params?: string[]; body: ContentNode };

export type ArtifactSpec = {
  /** Rendered with the same placeholders as the content, so a path may carry `{name|kebab}`. */
  path: string;
  when?: Condition;
  forEach?: IterableSource;
  content: ContentNode;
};

/** Contributions to named places in a shared file — the Tier 4 route without text surgery. */
export type SeamContribution = {
  moduleImports?: { symbol: string; from: string; register?: string }[];
  decorators?: {
    target: 'endpoint' | 'dataType';
    when?: Condition;
    decorator: string;
    imports?: string[];
  }[];
  bootstrap?: { hook: 'beforeListen' | 'afterCreate'; call: string; imports?: string[] }[];
  env?: { key: string; required?: boolean; default?: string; secret?: boolean }[];
};

export type PluginBundleV3 = {
  formatVersion: 3;
  subTemplates?: Record<string, SubTemplate>;
  artifacts?: ArtifactSpec[];
  seams?: SeamContribution;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  scripts?: Record<string, string>;
  /** Paths written by an earlier version that this one no longer owns. */
  removePaths?: string[];
};

export function matches(condition: Condition | undefined, scope: Scope): boolean {
  if (!condition) return true;

  return Object.entries(condition).every(([key, expected]) => {
    const actual = scope[key];

    if (expected !== null && typeof expected === 'object') {
      if ('in' in expected) return expected.in.some((value) => value === actual);
      if ('not' in expected) return expected.not !== actual;
    }

    return expected === actual;
  });
}

/** Every path an artifact list can write, without rendering — the basis for the ownedPaths check. */
export function declaredPaths(artifacts: ArtifactSpec[] | undefined): string[] {
  return (artifacts ?? []).map((artifact) => artifact.path);
}
