import { DECLARATION_PLACEHOLDERS, DECLARATION_REQUIRED } from './lint.js';
import type { ModelDeclarationSpec } from './render.js';

// Type-level twin of lintDeclaration: a wrong placeholder is a type error while typing, before
// anything is saved or rendered. lintDeclaration stays the authority at runtime.

type Known = { [K in keyof typeof DECLARATION_PLACEHOLDERS]: (typeof DECLARATION_PLACEHOLDERS)[K][number] };
// Via an alias: bunup's d.ts bundler does not rename a `typeof` inside a template literal type.
type Allowed = { [K in keyof typeof DECLARATION_PLACEHOLDERS]: Join<(typeof DECLARATION_PLACEHOLDERS)[K]> };
type Needed = { [K in keyof typeof DECLARATION_REQUIRED]: (typeof DECLARATION_REQUIRED)[K][number] };

// Braces that hold code, not a name (`z.object({ a: 1 })`), are not placeholders — same rule as the
// lint regex. Inlined on purpose: bunup's d.ts bundler drops a separate alias for this union.
type PlaceholdersIn<S extends string> = S extends `${string}{${infer Name}}${infer Rest}`
  ? (Name extends '' | `${string}${' ' | ':' | ',' | '(' | ')' | '{' | ';' | '.'}${string}` ? never : Name) | PlaceholdersIn<Rest>
  : never;

type Join<Names extends readonly string[]> = Names extends readonly [infer Head extends string, ...infer Tail extends readonly string[]]
  ? Tail extends readonly [] ? `{${Head}}` : `{${Head}} ${Join<Tail>}`
  : 'none';

// A wrong value becomes `S & { error: "…" }`: not assignable, and the message shows in the error.
type Failing<S extends string, Message extends string> = S & { error: Message };
type Missing<K extends keyof Known, S extends string> = Exclude<K extends keyof Needed ? Needed[K] : never, PlaceholdersIn<S>>;

type CheckField<K extends keyof Known, S extends string> = [Exclude<PlaceholdersIn<S>, Known[K]>] extends [never]
  ? [Missing<K, S>] extends [never]
    ? S
    : Failing<S, `${K} needs {${Missing<K, S>}}`>
  : Failing<S, `{${Exclude<PlaceholdersIn<S>, Known[K]>}} is not a placeholder in ${K}; allowed: ${Allowed[K]}`>;

export type CheckedDeclaration<T> = {
  [K in keyof T]: K extends keyof Known ? (T[K] extends string ? CheckField<K, T[K]> : T[K]) : T[K];
} & Record<Exclude<keyof T, keyof ModelDeclarationSpec>, never>;

/**
 * The shape of a model declaration (header, fieldLine, templates), with autocomplete and every
 * placeholder checked by the compiler: `{nmae}` in fieldLine or an arrayTemplate without
 * `{type}` is red before it is saved. Returns the shape unchanged.
 */
export function defineDeclaration<const T extends Partial<ModelDeclarationSpec>>(shape: T & CheckedDeclaration<T>): T {
  return shape;
}
