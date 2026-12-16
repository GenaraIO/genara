import type { DataTypeDefinition, TypeSemantics } from '../../core/vocabulary.js';

const base = (
  id: string,
  label: string,
  semantics: TypeSemantics,
  type: string,
): DataTypeDefinition => ({
  id,
  label,
  semantics,
  source: 'core',
  mappings: { typescript: { type } },
});

/**
 * The types a TypeScript project has before any plugin. Ids are the uppercase names the spec
 * carries today; the language-neutral ones from TYPE-VOCABULARY-CONCEPT.md need a DB migration.
 */
export const TYPESCRIPT_VOCABULARY: DataTypeDefinition[] = [
  base('STRING', 'String', 'text', 'string'),
  base('NUMBER', 'Number', 'number', 'number'),
  base('BOOLEAN', 'Boolean', 'boolean', 'boolean'),
  base('DATE', 'Date', 'temporal', 'Date'),
  base('BIGINT', 'BigInt', 'integer', 'bigint'),
  base('UNKNOWN', 'Unknown', 'opaque', 'unknown'),
  base('INTEGER', 'Integer', 'integer', 'number'),
  base('DOUBLE', 'Double', 'number', 'number'),
];
