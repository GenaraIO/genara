// Empty stays empty, or the optional base URL could never be cleared again.
export const withLeadingSlash = (value: string): string =>
  value.length === 0 || value.startsWith("/") ? value : `/${value}`;
