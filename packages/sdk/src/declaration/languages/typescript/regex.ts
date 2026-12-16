/** A regex literal of a translated pattern; the u flag reads \p{..} and counts code points, as Rust does. */
export function formatTypescriptRegex(pattern: string): string {
  let body = '';
  let escaped = false;
  // Escapes every slash a backslash does not already escape, so only the closing one ends the literal.
  for (const character of pattern) {
    if (escaped) body += character;
    else body += character === '/' ? '\\/' : character;
    escaped = !escaped && character === '\\';
  }
  return `/${body}/u`;
}
