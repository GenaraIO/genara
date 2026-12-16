/**
 * How an import binds its name. `module` imports the module itself (`import uuid` in Python, a
 * side-effect import in TypeScript); `type`, `default` and `namespace` are TypeScript forms.
 */
export type ImportForm = 'named' | 'type' | 'default' | 'namespace' | 'module';

/** One recorded import: what comes from where, and the local name the code uses for it. */
export type ImportEntry = {
  module: string;
  /** The exported name; empty for `module`, `default` and `namespace` imports. */
  name: string;
  /** The name in this file; it differs from `name` only when aliased. */
  local: string;
  form: ImportForm;
};

export type UseOptions = {
  /** The local name wanted instead of `name`; a taken one still gets a number appended. */
  as?: string;
  form?: ImportForm;
};

export type WriterLanguage = {
  /** One indentation step. */
  indent: string;
  /** The import block for these entries, empty when there are none. */
  formatImports(entries: ImportEntry[]): string;
  /** `head items tail` at `indent`: on one line if it fits, otherwise broken the language's way. */
  wrap(indent: string, head: string, items: string[], tail: string): string;
  /** The name a `module` import puts into code, e.g. the dotted path in Python. */
  pickModuleReference(module: string): string;
  /** The language's numbered form of a taken name (`LanguageProfile.uniqueName`); the result joins `taken`. */
  uniqueName(name: string, taken: Set<string>): string;
};

// A type import and a value import of the same name are one binding.
const buildBinding = (module: string, name: string, form: ImportForm): string =>
  [form === 'type' ? 'named' : form, module, name].join('\u0000');

/**
 * Collects the imports and body lines of one generated file, after Smithy's SymbolWriter:
 * `use` returns the name to write and records its import, so the two cannot drift apart.
 */
export class CodeWriter<Options extends UseOptions = UseOptions> {
  private readonly entries = new Map<string, ImportEntry>();
  // Each local name and the binding it stands for; a declared name maps to ''.
  private readonly locals = new Map<string, string>();
  private readonly taken = new Set<string>();
  private readonly body: string[] = [];
  private level = 0;

  constructor(private readonly language: WriterLanguage) {}

  /**
   * Records an import and returns the name the code must use. The same import twice returns the
   * same name; a clash with another import or a declared name gets the language's numbered form.
   */
  use(module: string, name = '', options: Options = {} as Options): string {
    const form = options.form ?? (name === '' ? 'module' : 'named');
    const imported = form === 'named' || form === 'type' ? name : '';
    const binding = buildBinding(module, imported, form);
    const plain = form === 'module' ? this.language.pickModuleReference(module) : name;
    const wanted = options.as ?? plain;
    const key = `${binding}\u0000${wanted}`;
    const found = this.entries.get(key);
    if (found !== undefined) {
      // A value import serves type positions too, so one value use upgrades a type-only import.
      if (form === 'named') found.form = 'named';
      return found.local;
    }

    // A side-effect import binds no name, so it takes none from the file.
    const local = wanted === '' ? '' : this.pickLocal(wanted, binding);
    this.entries.set(key, { module, name: imported, local, form });
    return local;
  }

  /** Reserves names the file declares itself, so no import takes them. Call it before `use`. */
  declare(...names: string[]): this {
    for (const name of names) {
      if (this.locals.get(name)) throw new Error(`"${name}" is already imported in this file.`);
      this.locals.set(name, '');
      this.taken.add(name);
    }
    return this;
  }

  /** Writes a line at the current indentation; a multi-line text gets every line indented. */
  line(text = ''): this {
    const prefix = this.language.indent.repeat(this.level);
    for (const each of text.split('\n')) this.body.push(each === '' ? '' : `${prefix}${each}`);
    return this;
  }

  /** Writes what `body` writes one indentation step deeper. */
  indent(body: () => void): this {
    this.level += 1;
    try {
      body();
    } finally {
      this.level -= 1;
    }
    return this;
  }

  /** `head items tail` on one line if it fits, otherwise wrapped the language's way. */
  wrap(head: string, items: string[], tail: string): this {
    this.body.push(this.language.wrap(this.language.indent.repeat(this.level), head, items, tail));
    return this;
  }

  /** The imports recorded from `module`, for templates that lay out their own import lines. */
  listImports(module: string): ImportEntry[] {
    return [...this.entries.values()].filter((entry) => entry.module === module).map((entry) => ({ ...entry }));
  }

  /** The import block alone, for templates that place it themselves. */
  formatImports(): string {
    return this.language.formatImports([...this.entries.values()]);
  }

  /** The imports, a blank line, then the body with a closing newline. */
  toString(): string {
    const body = this.body.length > 0 ? `${this.body.join('\n')}\n` : '';
    const imports = this.formatImports();
    if (imports === '') return body;
    return body === '' ? `${imports}\n` : `${imports}\n\n${body}`;
  }

  private pickLocal(wanted: string, binding: string): string {
    const local = this.language.uniqueName(wanted, this.taken);
    this.locals.set(local, binding);
    return local;
  }
}

/** A writer for `language`; each language module builds its own factory on top. */
export function createWriter<Options extends UseOptions = UseOptions>(language: WriterLanguage): CodeWriter<Options> {
  return new CodeWriter<Options>(language);
}
