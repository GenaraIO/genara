import type { DataTypeDefinition, TypeSemantics } from '../../core/vocabulary.js';

const base = (
  id: string,
  label: string,
  semantics: TypeSemantics,
  type: string,
  imports: string[] = [],
): DataTypeDefinition => ({
  id,
  label,
  semantics,
  source: 'core',
  mappings: { python: { type, ...(imports.length > 0 ? { imports } : {}) } },
});

/** The types a Python project has before any plugin. Same spec ids, different expressions. */
export const PYTHON_VOCABULARY: DataTypeDefinition[] = [
  base('STRING', 'String', 'text', 'str'),
  base('NUMBER', 'Number', 'number', 'float'),
  base('BOOLEAN', 'Boolean', 'boolean', 'bool'),
  base('DATE', 'Date', 'temporal', 'datetime', ['from datetime import datetime']),
  // Python's int is arbitrary precision, so BIGINT and INTEGER are the same expression.
  base('BIGINT', 'BigInt', 'integer', 'int'),
  base('UNKNOWN', 'Unknown', 'opaque', 'Any', ['from typing import Any']),
  base('INTEGER', 'Integer', 'integer', 'int'),
  base('DOUBLE', 'Double', 'number', 'float'),
];
