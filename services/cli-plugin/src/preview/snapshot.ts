import { readFileSync } from 'node:fs';
import path from 'node:path';
import { parseManifestV2, type PluginManifestV2 } from '@genara-io/plugin-sdk';
import {
  DECLARATION_PLACEHOLDERS,
  DEFAULT_LANGUAGE,
  lintDeclaration,
  previewDeclaration,
  type DeclarationLintIssue,
  type PreviewField,
} from '@genara-io/plugin-sdk/declaration';

// What `genara plugin dev` renders: the plugin's modelDeclaration against fixed demo types, with
// the same renderer the generator and the frontend use. Pure — server.ts adds watch and serve.

const field = (name: string, type: string, isRequired = true, isArray = false): PreviewField => ({
  name,
  type,
  isRequired,
  isArray,
});

export const DEMO_TYPES: { name: string; fields: PreviewField[] }[] = [
  {
    name: 'Invoice',
    fields: [
      field('id', 'INTEGER'),
      field('amount', 'DOUBLE'),
      field('dueDate', 'DATE', false),
      field('tags', 'STRING', false, true),
      field('paid', 'BOOLEAN'),
    ],
  },
  {
    name: 'Customer',
    fields: [field('id', 'INTEGER'), field('name', 'STRING'), field('lifetimeValue', 'BIGINT'), field('active', 'BOOLEAN')],
  },
  // Types the plugin does not map fall back to the language's bare type — shown on purpose.
  { name: 'WithContributedTypes', fields: [field('total', 'MONEY'), field('contact', 'EMAIL')] },
  { name: 'Empty', fields: [] },
];

export type PreviewSnapshot = {
  at: string;
  dir: string;
  manifestErrors: string[];
  id?: string;
  version?: string;
  language?: string;
  styleId?: string;
  declaration?: PluginManifestV2['contributes']['modelDeclaration'];
  imports?: string[];
  lint?: DeclarationLintIssue[];
  renders?: { name: string; code?: string; error?: string }[];
  placeholders: typeof DECLARATION_PLACEHOLDERS;
};

export function readPluginManifest(dir: string): PluginManifestV2 {
  const parsed = parseManifestV2(JSON.parse(readFileSync(path.join(dir, 'plugin.json'), 'utf8')));
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return parsed.manifest;
}

const message = (error: unknown): string => (error instanceof Error ? error.message : String(error));

/** Reads the plugin (and the contributors beside it) and renders; never throws — errors are content. */
export function previewSnapshot(dir: string, others: string[] = []): PreviewSnapshot {
  const base: PreviewSnapshot = {
    at: new Date().toISOString(),
    dir,
    manifestErrors: [],
    placeholders: DECLARATION_PLACEHOLDERS,
  };

  let manifest: PluginManifestV2;
  try {
    manifest = readPluginManifest(dir);
  } catch (error) {
    return { ...base, manifestErrors: [`plugin.json: ${message(error)}`] };
  }

  const contributors = [manifest];
  for (const other of others) {
    try {
      contributors.push(readPluginManifest(other));
    } catch (error) {
      return { ...base, manifestErrors: [`${other}/plugin.json: ${message(error)}`] };
    }
  }

  const declaration = manifest.contributes.modelDeclaration;
  const named = { ...base, id: manifest.id, version: manifest.version };
  if (!declaration) {
    return {
      ...named,
      manifestErrors: ['contributes.modelDeclaration is missing — nothing to render (imperative plugin?)'],
    };
  }

  const styleId = manifest.contributes.declarationStyles?.[0]?.id;
  const language = declaration.language ?? DEFAULT_LANGUAGE;
  const renders = DEMO_TYPES.map(({ name, fields }) => {
    try {
      const code = previewDeclaration({
        ref: { kind: 'plugin', pluginId: manifest.id, style: styleId ?? declaration.id },
        contributors,
        name,
        fields,
        language,
      });
      return { name, code: code ?? '// style declares no model shape' };
    } catch (error) {
      return { name, error: message(error) };
    }
  });

  return {
    ...named,
    manifestErrors: styleId
      ? []
      : ['contributes.declarationStyles is empty — the style cannot be picked in the stack builder'],
    language,
    styleId,
    declaration,
    imports: declaration.imports ?? [],
    lint: lintDeclaration(declaration),
    renders,
  };
}
