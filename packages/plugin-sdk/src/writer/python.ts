import { formatPythonImports, wrapPythonCall } from '../declaration/languages/python/format.js';
import { PYTHON } from '../declaration/languages/python/index.js';
import { createWriter, type CodeWriter, type ImportEntry, type WriterLanguage } from './core.js';

export type PythonUseOptions = {
  /** The local name wanted; a taken one still gets `PYTHON.uniqueName`'s `_2`, `_3`, ... */
  as?: string;
};

export type PythonWriter = CodeWriter<PythonUseOptions>;

function formatPythonImportLine(entry: ImportEntry): string {
  if (entry.form === 'named') return `from ${entry.module} import ${entry.local === entry.name ? entry.name : `${entry.name} as ${entry.local}`}`;
  if (entry.local === entry.module) return `import ${entry.module}`;
  // `import a.b as x` binds `x`, but the code would still write the dotted path it was handed.
  if (entry.module.includes('.')) throw new Error(`"import ${entry.module}" cannot be aliased to "${entry.local}".`);
  return `import ${entry.module} as ${entry.local}`;
}

/** The Python writer language: four-space indent, imports and wrapping as ruff lays them out. */
export const PYTHON_WRITER_LANGUAGE: WriterLanguage = {
  indent: '    ',
  formatImports: (entries) => formatPythonImports(entries.map(formatPythonImportLine)),
  wrap: wrapPythonCall,
  pickModuleReference: (module) => module,
  uniqueName: PYTHON.uniqueName,
};

/**
 * A writer for one Python file. `use(module, name)` writes `from module import name`;
 * `use(module)` writes `import module` and returns the module path to qualify names with.
 */
export function createPythonWriter(): PythonWriter {
  return createWriter<PythonUseOptions>(PYTHON_WRITER_LANGUAGE);
}
