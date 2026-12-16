import {
  builtinDeclarationStyleIds,
  findBuiltinLanguage,
  isBuiltinDeclarationStyle,
} from './declaration/preview.js';
import { DEFAULT_LANGUAGE } from './declaration/languages/index.js';
import type { PluginManifestV2 } from './manifest.js';

// Re-exported so callers keep one import for the style vocabulary; the tables themselves live
// with the language whose syntax they are, under declaration/languages/.
export { isBuiltinDeclarationStyle };

/** Built-in styles of the host's default language; other languages ask the profile directly. */
export const BUILTIN_DECLARATION_STYLE_IDS: readonly string[] =
  builtinDeclarationStyleIds(DEFAULT_LANGUAGE);

// A bare style id is ambiguous: two plugins may contribute the same one.
export type DeclarationStyleRef =
  | { kind: 'builtin'; style: string }
  | { kind: 'plugin'; pluginId: string; style: string }
  /** Rows written before styles named their plugin; resolved by search. */
  | { kind: 'unqualified'; style: string };

// A built-in of the host's language or a built-in model shape of any other, such as Go's `struct`.
const isAnyBuiltin = (style: string): boolean => isBuiltinDeclarationStyle(style) || findBuiltinLanguage(style) !== undefined;

/** An explicit `pluginId` wins; without one, anything but a built-in id stays unqualified. */
export function declarationStyleRef(
  style: string | null | undefined,
  pluginId?: string | null,
): DeclarationStyleRef | undefined {
  if (!style) return undefined;
  if (pluginId) return { kind: 'plugin', pluginId, style };
  if (isAnyBuiltin(style)) return { kind: 'builtin', style };
  return { kind: 'unqualified', style };
}

export type DeclarationStyleOwner = {
  /** Absent for built-in styles — the template renders those itself. */
  manifest?: PluginManifestV2;
  style: string;
  /** A built-in model shape of another language than the host's; a service of the host's language uses its default. */
  language?: string;
};

export class DeclarationStyleError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DeclarationStyleError';
  }
}

/** Matches on BOTH ids, so a style never resolves to a namesake from another plugin. */
export function resolveDeclarationStyle(
  ref: DeclarationStyleRef,
  manifests: PluginManifestV2[],
): DeclarationStyleOwner {
  if (ref.kind === 'builtin') {
    if (isBuiltinDeclarationStyle(ref.style)) return { style: ref.style };
    const language = findBuiltinLanguage(ref.style);
    if (language === undefined) throw new DeclarationStyleError(`unknown built-in declaration style "${ref.style}"`);
    return { style: ref.style, language };
  }

  const contributes = (manifest: PluginManifestV2): boolean =>
    (manifest.contributes.declarationStyles ?? []).some((entry) => entry.id === ref.style);

  if (ref.kind === 'plugin') {
    const owner = manifests.find((manifest) => manifest.id === ref.pluginId);
    if (!owner) {
      throw new DeclarationStyleError(
        `declaration style "${ref.style}" requires plugin "${ref.pluginId}", which is not installed`,
      );
    }
    if (!contributes(owner)) {
      throw new DeclarationStyleError(
        `plugin "${ref.pluginId}" no longer contributes declaration style "${ref.style}"`,
      );
    }
    return { manifest: owner, style: ref.style };
  }

  const owners = manifests.filter(contributes);
  if (owners.length === 0) {
    throw new DeclarationStyleError(`no installed plugin provides declaration style "${ref.style}"`);
  }
  if (owners.length > 1) {
    throw new DeclarationStyleError(
      `declaration style "${ref.style}" is contributed by ${owners.map((m) => m.id).join(', ')} — ` +
        `the data type must name which plugin it means`,
    );
  }
  return { manifest: owners[0], style: ref.style };
}
