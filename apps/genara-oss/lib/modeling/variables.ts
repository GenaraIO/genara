export type VariableKind = 'plaintext' | 'secret' | 'file';

export type StoredKind = { kind: VariableKind; masked: boolean; fileName: string | null };

type KindInput = { kind?: VariableKind | undefined; masked?: boolean | undefined; fileName?: string | undefined };
type KindCurrent = { kind: string; masked: boolean; fileName?: string | null | undefined };

const isNoValue = (kind: string | undefined): boolean => kind === 'secret' || kind === 'file';

// Secret and file are never masked; a file keeps its name (sent, else stored), every other kind has none.
export function resolveStoredKind(input: KindInput, current?: KindCurrent): StoredKind | undefined {
  if (input.kind === undefined && input.masked === undefined && input.fileName === undefined) return undefined;
  const kind: VariableKind = input.kind ?? (current?.kind === 'secret' || current?.kind === 'file' ? current.kind : 'plaintext');
  if (kind === 'file') return { kind: 'file', masked: false, fileName: input.fileName ?? current?.fileName ?? null };
  if (kind === 'secret') return { kind: 'secret', masked: false, fileName: null };
  const keptMask = isNoValue(current?.kind) ? false : (current?.masked ?? false);
  return { kind: 'plaintext', masked: input.masked ?? keptMask, fileName: null };
}

/** True when this program may keep a value: a plain, unmasked variable only. */
export const keepsValue = (stored: Pick<StoredKind, 'kind' | 'masked'>): boolean => stored.kind === 'plaintext' && !stored.masked;

/** Every service that carries the key: the listed ones plus each one with an own value. */
export const mergeServiceIds = (serviceIds: string[], overrides: Record<string, string>): string[] => [...new Set([...serviceIds, ...Object.keys(overrides)])];
