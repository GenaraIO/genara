import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { getGenaraHome } from '../home';

// Read per call, not at import: a test points it at its own file.
const trustFile = (): string => process.env.GENARA_TRUST_FILE ?? path.join(getGenaraHome(), 'trusted-plugins.json');

type Trusted = Record<string, string[]>;

function readTrusted(): Trusted {
  if (!existsSync(/*turbopackIgnore: true*/ trustFile())) return {};
  try {
    return JSON.parse(readFileSync(/*turbopackIgnore: true*/ trustFile(), 'utf8')) as Trusted;
  } catch {
    // A damaged file trusts nothing: the safe reading of "cannot tell" is "no".
    return {};
  }
}

/** True only for exactly this build of this plugin: a new checksum asks again. */
export const isTrusted = (id: string, checksum: string): boolean => (readTrusted()[id] ?? []).includes(checksum);

export function trust(id: string, checksum: string): void {
  const trusted = readTrusted();
  trusted[id] = [...new Set([...(trusted[id] ?? []), checksum])];
  mkdirSync(path.dirname(trustFile()), { recursive: true });
  writeFileSync(trustFile(), `${JSON.stringify(trusted, null, 2)}\n`, 'utf8');
}
