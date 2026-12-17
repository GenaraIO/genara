/**
 * Build a flag-free, fully-anchored clone of a component regex so a string can be
 * tested for an exact match. Component regexes are intentionally unanchored (and some
 * carry the `g` flag, which makes `.test` stateful), so negative tests need a clean,
 * anchored copy to assert that invalid strings are NOT accepted end-to-end.
 */
export const fullMatch = (regex: RegExp, value: string): boolean =>
  new RegExp(`^(?:${regex.source})$`).test(value);
