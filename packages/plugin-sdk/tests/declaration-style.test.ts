import { describe, expect, it } from 'bun:test';
import {
  declarationStyleRef,
  DeclarationStyleError,
  isBuiltinDeclarationStyle,
  resolveDeclarationStyle,
} from '../src/declaration-style.js';
import type { PluginManifestV2 } from '../src/manifest.js';
import {
  builtinModelStyleIds,
  findBuiltinLanguage,
  LANGUAGE_PROFILES,
  previewConstraintIssues,
  previewDeclaration,
  previewDeclarationNotices,
} from '../src/declaration/index.js';

const manifest = (id: string, styles: string[]): PluginManifestV2 =>
  ({
    manifestVersion: 2,
    id,
    version: '1.0.0',
    displayName: id,
    description: '',
    vendor: 'genara',
    contributes: {
      declarationStyles: styles.map((style) => ({
        id: style,
        label: style,
        description: '',
        badge: style.toUpperCase(),
        preview: { header: '', footer: '', fieldLine: '', typeMap: {}, fallbackType: '', emptyBody: '' },
      })),
      modelDeclaration: {
        id: styles[0] ?? 'none',
        strategy: styles[0] ?? '',
        header: '',
        footer: '',
        fieldLine: '',
        emptyBody: '',
      },
    },
  }) as unknown as PluginManifestV2;

const zod = manifest('genara/zod', ['zod']);
const valibot = manifest('genara/valibot', ['valibot']);
const rival = manifest('acme/schemas', ['zod']);

describe('declarationStyleRef', () => {
  it('is absent without a style', () => {
    expect(declarationStyleRef(null)).toBeUndefined();
    expect(declarationStyleRef(undefined, 'genara/zod')).toBeUndefined();
  });

  it('takes an explicit plugin at face value', () => {
    expect(declarationStyleRef('zod', 'genara/zod')).toEqual({
      kind: 'plugin',
      pluginId: 'genara/zod',
      style: 'zod',
    });
  });

  it('reads a known id without a plugin as built-in', () => {
    expect(declarationStyleRef('interface')).toEqual({ kind: 'builtin', style: 'interface' });
  });

  it('leaves a legacy row unqualified rather than guessing', () => {
    expect(declarationStyleRef('zod')).toEqual({ kind: 'unqualified', style: 'zod' });
  });

  it('lets an explicit plugin override a built-in id', () => {
    expect(declarationStyleRef('interface', 'acme/schemas')).toEqual({
      kind: 'plugin',
      pluginId: 'acme/schemas',
      style: 'interface',
    });
  });
});

describe('isBuiltinDeclarationStyle', () => {
  it('knows the styles the template renders itself', () => {
    expect(isBuiltinDeclarationStyle('interface')).toBe(true);
    expect(isBuiltinDeclarationStyle('type')).toBe(true);
    expect(isBuiltinDeclarationStyle('enum')).toBe(true);
    expect(isBuiltinDeclarationStyle('zod')).toBe(false);
  });
});

describe('DeclarationStyleError', () => {
  it('carries its message', () => {
    expect(new DeclarationStyleError('nope').message).toBe('nope');
  });
});

describe('resolveDeclarationStyle', () => {
  it('resolves a built-in without any plugin installed', () => {
    expect(resolveDeclarationStyle({ kind: 'builtin', style: 'interface' }, [])).toEqual({
      style: 'interface',
    });
  });

  it('rejects a built-in the template does not render', () => {
    expect(() => resolveDeclarationStyle({ kind: 'builtin', style: 'record' }, [])).toThrow(
      DeclarationStyleError,
    );
  });

  it('picks the named plugin even when another contributes the same id', () => {
    const owner = resolveDeclarationStyle(
      { kind: 'plugin', pluginId: 'acme/schemas', style: 'zod' },
      [zod, rival],
    );
    expect(owner.manifest?.id).toBe('acme/schemas');
  });

  it('fails when the named plugin is not installed', () => {
    expect(() =>
      resolveDeclarationStyle({ kind: 'plugin', pluginId: 'genara/zod', style: 'zod' }, [valibot]),
    ).toThrow(/not installed/);
  });

  it('fails when the named plugin dropped the style', () => {
    expect(() =>
      resolveDeclarationStyle({ kind: 'plugin', pluginId: 'genara/valibot', style: 'zod' }, [
        valibot,
      ]),
    ).toThrow(/no longer contributes/);
  });

  it('resolves an unqualified style while it is unambiguous', () => {
    const owner = resolveDeclarationStyle({ kind: 'unqualified', style: 'zod' }, [zod, valibot]);
    expect(owner.manifest?.id).toBe('genara/zod');
  });

  it('refuses an unqualified style two plugins contribute', () => {
    expect(() => resolveDeclarationStyle({ kind: 'unqualified', style: 'zod' }, [zod, rival])).toThrow(
      /must name which plugin/,
    );
  });

  // A manifest with no contributions at all — the `?? []` fallbacks.
  it('ignores a plugin that contributes no styles', () => {
    const bare = { manifestVersion: 2, id: 'genara/bare', contributes: {} } as unknown as PluginManifestV2;

    expect(() => resolveDeclarationStyle({ kind: 'unqualified', style: 'zod' }, [bare])).toThrow(
      /no installed plugin/,
    );
    expect(() =>
      resolveDeclarationStyle({ kind: 'plugin', pluginId: 'genara/bare', style: 'zod' }, [bare]),
    ).toThrow(/no longer contributes/);
  });

  it('fails when nothing provides an unqualified style', () => {
    expect(() => resolveDeclarationStyle({ kind: 'unqualified', style: 'zod' }, [valibot])).toThrow(
      /no installed plugin/,
    );
  });
});

describe('built-in model shapes of other languages', () => {
  it('reads Go\'s struct and Python\'s dataclass as built-ins and names their language', () => {
    expect(declarationStyleRef('struct')).toEqual({ kind: 'builtin', style: 'struct' });
    expect(resolveDeclarationStyle({ kind: 'builtin', style: 'struct' }, [])).toEqual({ style: 'struct', language: 'go' });
    expect(resolveDeclarationStyle({ kind: 'builtin', style: 'dataclass' }, [])).toEqual({ style: 'dataclass', language: 'python' });
    expect(findBuiltinLanguage('interface')).toBe('typescript');
    // An enum spelling belongs to every language, so it names none.
    expect(findBuiltinLanguage('enum-pascal')).toBeUndefined();
    expect(findBuiltinLanguage('zod')).toBeUndefined();
  });

  it('keeps every built-in model id unique across languages, so the stored id alone names the language', () => {
    const ids = Object.keys(LANGUAGE_PROFILES).flatMap((language) => builtinModelStyleIds(language));
    expect(ids.length).toBeGreaterThan(0);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it('previews a built-in model shape in its own language without being told which', () => {
    const fields = [{ name: 'email', type: 'STRING', isRequired: true, isArray: false }];
    expect(previewDeclaration({ ref: { kind: 'builtin', style: 'struct' }, contributors: [], name: 'User', fields })).toContain('type User struct {');
    expect(previewDeclaration({ ref: { kind: 'builtin', style: 'dataclass' }, contributors: [], name: 'User', fields })).toContain('class User:');
    expect(previewDeclarationNotices({ ref: { kind: 'builtin', style: 'struct' }, contributors: [], fields })).toEqual([]);
    expect(previewConstraintIssues({ ref: { kind: 'builtin', style: 'struct' }, contributors: [], fields })).toEqual([]);
    // An asked-for language still wins: the export of a TypeScript service gets nothing for Go's struct.
    expect(previewDeclaration({ ref: { kind: 'builtin', style: 'struct' }, contributors: [], name: 'User', fields, language: 'typescript' })).toBeUndefined();
  });
});
