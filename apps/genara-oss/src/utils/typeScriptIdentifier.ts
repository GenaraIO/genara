const SAFE_IDENTIFIER_CHARS = /^[A-Za-z_][A-Za-z0-9_]*$/;

export const isValidTypeScriptIdentifier = (name: string): boolean =>
  SAFE_IDENTIFIER_CHARS.test(name);
