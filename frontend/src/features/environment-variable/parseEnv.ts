export type ParsedEnvEntry = {
  key: string;
  value: string;
  masked: boolean;
};

const SENSITIVE_KEY_HINTS = [
  'SECRET',
  'TOKEN',
  'PASSWORD',
  'PASSWD',
  'PRIVATE',
  'CREDENTIAL',
  'APIKEY',
  '_KEY',
];

const KEY_PATTERN = /^[A-Za-z_][A-Za-z0-9_]*$/;

const unquote = (value: string): string => {
  const quoted = /^(["'])([\s\S]*)\1$/.exec(value);
  return quoted ? quoted[2] : value;
};

export const looksSensitive = (key: string): boolean => {
  const upper = key.toUpperCase();
  return SENSITIVE_KEY_HINTS.some((hint) => upper.includes(hint));
};

export function parseEnvFile(text: string): ParsedEnvEntry[] {
  const entries = new Map<string, ParsedEnvEntry>();

  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;

    const separator = line.indexOf('=');
    if (separator <= 0) continue;

    const key = line
      .slice(0, separator)
      .replace(/^export\s+/, '')
      .trim();
    if (!KEY_PATTERN.test(key)) continue;

    entries.set(key, {
      key,
      value: unquote(line.slice(separator + 1).trim()),
      masked: looksSensitive(key),
    });
  }

  return [...entries.values()];
}
