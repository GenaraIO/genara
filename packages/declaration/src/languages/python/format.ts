/** The line length io.genara.ruff configures; generated code stays inside it so `ruff format --check` passes. */
export const PYTHON_LINE_LENGTH = 120;

// `sys.stdlib_module_names` of CPython 3.13 (the ruff target), private modules left out.
const STDLIB = new Set(
  (
    'abc antigravity argparse array ast asyncio atexit base64 bdb binascii bisect builtins bz2 cProfile calendar cmath cmd code ' +
    'codecs codeop collections colorsys compileall concurrent configparser contextlib contextvars copy copyreg csv ctypes curses ' +
    'dataclasses datetime dbm decimal difflib dis doctest email encodings ensurepip enum errno faulthandler fcntl filecmp fileinput ' +
    'fnmatch fractions ftplib functools gc genericpath getopt getpass gettext glob graphlib grp gzip hashlib heapq hmac html http ' +
    'idlelib imaplib importlib inspect io ipaddress itertools json keyword linecache locale logging lzma mailbox marshal math ' +
    'mimetypes mmap modulefinder msvcrt multiprocessing netrc nt ntpath nturl2path numbers opcode operator optparse os pathlib pdb ' +
    'pickle pickletools pkgutil platform plistlib poplib posix posixpath pprint profile pstats pty pwd py_compile pyclbr pydoc ' +
    'pydoc_data pyexpat queue quopri random re readline reprlib resource rlcompleter runpy sched secrets select selectors shelve ' +
    'shlex shutil signal site smtplib socket socketserver sqlite3 sre_compile sre_constants sre_parse ssl stat statistics string ' +
    'stringprep struct subprocess symtable sys sysconfig syslog tabnanny tarfile tempfile termios textwrap this threading time ' +
    'timeit tkinter token tokenize tomllib trace traceback tracemalloc tty turtle turtledemo types typing unicodedata unittest ' +
    'urllib uuid venv warnings wave weakref webbrowser winreg winsound wsgiref xml xmlrpc zipapp zipfile zipimport zlib zoneinfo'
  ).split(' '),
);

// The ruff/isort default section order: __future__, standard library, third party, first party (`app`), relative.
const SECTION_COUNT = 5;

type Alias = { name: string; alias: string };
type StraightImport = { module: string; alias: string };
type FromImport = { level: number; module: string; names: Alias[] };

// `import a.b` or `import a.b as c, d`: everything after `import`.
const IMPORT_STATEMENT = /^import\s+(.+)$/;
// `from ..a.b import x`: the leading dots, the dotted module (none for `from . import`), the names.
const FROM_STATEMENT = /^from\s+(\.*)\s*([\p{ID_Start}_]\p{ID_Continue}*(?:\.[\p{ID_Start}_]\p{ID_Continue}*)*)?\s+import\s+(.+)$/u;
// A dotted module of Unicode identifiers, optionally `as` an identifier.
const DOTTED_ALIAS = /^([\p{ID_Start}_]\p{ID_Continue}*(?:\.[\p{ID_Start}_]\p{ID_Continue}*)*)(?:\s+as\s+([\p{ID_Start}_]\p{ID_Continue}*))?$/u;
// An imported identifier, optionally `as` another; `*` and dotted names do not match.
const NAME_ALIAS = /^([\p{ID_Start}_]\p{ID_Continue}*)(?:\s+as\s+([\p{ID_Start}_]\p{ID_Continue}*))?$/u;
// The names of a from-import wrapped in parentheses.
const PARENTHESISED = /^\((.*)\)$/;

/** The statements of an import block: a parenthesised from-import may span lines, blank lines are skipped. */
function splitStatements(lines: Iterable<string>): string[] {
  const statements: string[] = [];
  let pending = '';
  for (const block of lines) {
    for (const line of block.split('\n')) {
      const text = line.trim();
      if (text === '' && pending === '') continue;
      // Comments and continuations would not survive the reordering, so they are refused, not dropped.
      if (text.includes('#') || text.includes(';') || text.includes('\\')) throw new Error(`Cannot sort the import line "${text}": comments, ";" and "\\" are not kept.`);
      pending = pending === '' ? text : `${pending} ${text}`;
      if (pending.includes('(') && !pending.includes(')')) continue;
      statements.push(pending);
      pending = '';
    }
  }
  if (pending !== '') throw new Error(`Unclosed import "${pending}".`);
  return statements;
}

const splitList = (text: string): string[] => text.split(',').map((part) => part.trim());

function parseAliases(text: string, pattern: RegExp, statement: string, parenthesised: boolean): Alias[] {
  const parts = splitList(text);
  // A trailing comma leaves one empty part, which only a parenthesised list may have.
  if (parenthesised && parts.length > 1 && parts.at(-1) === '') parts.pop();
  return parts.map((part) => {
    const match = pattern.exec(part);
    if (match === null) throw new Error(`Cannot read the import "${statement}".`);
    return { name: match[1]!, alias: match[2] ?? '' };
  });
}

function parseImports(lines: Iterable<string>): { straight: StraightImport[]; from: FromImport[] } {
  const straight: StraightImport[] = [];
  const from: FromImport[] = [];
  for (const statement of splitStatements(lines)) {
    const plain = IMPORT_STATEMENT.exec(statement);
    if (plain !== null) {
      for (const { name, alias } of parseAliases(plain[1]!, DOTTED_ALIAS, statement, false)) straight.push({ module: name, alias });
      continue;
    }
    const match = FROM_STATEMENT.exec(statement);
    if (match === null || (match[1] === '' && match[2] === undefined)) throw new Error(`Cannot read the import "${statement}".`);
    const names = match[3]!.trim();
    const parenthesised = PARENTHESISED.exec(names);
    from.push({ level: match[1]!.length, module: match[2] ?? '', names: parseAliases(parenthesised?.[1] ?? names, NAME_ALIAS, statement, parenthesised !== null) });
  }
  return { straight, from };
}

const pickSection = (module: string, level: number): number => {
  if (level > 0) return 4;
  const root = module.split('.')[0]!;
  if (root === '__future__') return 0;
  if (STDLIB.has(root)) return 1;
  return root === 'app' ? 3 : 2;
};

// A digit 0-9.
const DIGIT = /[0-9]/;
const isDigit = (character: string | undefined): boolean => character !== undefined && DIGIT.test(character);

/**
 * Natural order as the `natord` crate ruff sorts with: digit runs by value (left-aligned after a
 * leading zero), everything else by code point.
 */
function compareNatural(left: string, right: string): number {
  const a = Array.from(left);
  const b = Array.from(right);
  let i = 0;
  let j = 0;
  for (;;) {
    if (i >= a.length || j >= b.length) return i >= a.length ? (j >= b.length ? 0 : -1) : 1;
    if (isDigit(a[i]) && isDigit(b[j])) {
      const leftAligned = a[i] === '0' || b[j] === '0';
      let bias = 0;
      for (;;) {
        const x = isDigit(a[i]);
        const y = isDigit(b[j]);
        if (!x || !y) {
          if (x !== y) return x ? 1 : -1;
          if (bias !== 0) return bias;
          break;
        }
        const difference = Math.sign(a[i]!.charCodeAt(0) - b[j]!.charCodeAt(0));
        if (leftAligned && difference !== 0) return difference;
        if (bias === 0) bias = difference;
        i += 1;
        j += 1;
      }
      continue;
    }
    const difference = Math.sign(a[i]!.codePointAt(0)! - b[j]!.codePointAt(0)!);
    if (difference !== 0) return difference;
    i += 1;
    j += 1;
  }
}

// ruff's `order-by-type`: CONSTANTS, then Classes, then everything else.
const rankName = (name: string): number => {
  if (name.length > 1 && name === name.toUpperCase() && name !== name.toLowerCase()) return 0;
  // An upper-case letter first; `_private` is no class.
  return /^\p{Uppercase}/u.test(name) ? 1 : 2;
};

/** ruff's member key: type, then the name ignoring case, then the name, then the alias. */
const compareMembers = (left: Alias, right: Alias): number =>
  rankName(left.name) - rankName(right.name) ||
  compareNatural(left.name.toLowerCase(), right.name.toLowerCase()) ||
  compareNatural(left.name, right.name) ||
  compareAliases(left.alias, right.alias);

// No alias sorts before any alias, as ruff's `None < Some`.
const compareAliases = (left: string, right: string): number =>
  left === right ? 0 : left === '' ? -1 : right === '' ? 1 : compareNatural(left, right);

const compareModules = (left: string, right: string): number =>
  compareNatural(left.toLowerCase(), right.toLowerCase()) || compareNatural(left, right);

const formatAlias = ({ name, alias }: Alias): string => (alias === '' ? name : `${name} as ${alias}`);

type FromStatement = { level: number; module: string; names: Alias[] };

const renderFrom = ({ level, module, names }: FromStatement): string => {
  const head = `from ${'.'.repeat(level)}${module} import `;
  const line = `${head}${names.map(formatAlias).join(', ')}`;
  return line.length <= PYTHON_LINE_LENGTH ? line : `${head}(\n${names.map((name) => `    ${formatAlias(name)},`).join('\n')}\n)`;
};

/** Plain names of one module merge into one statement; each `as` import stays its own, as with ruff's default `combine-as-imports = false`. */
function groupFrom(imports: FromImport[]): FromStatement[] {
  type Group = FromStatement & { aliased: Map<string, Alias> };
  const byModule = new Map<string, Group>();
  for (const entry of imports) {
    const key = `${entry.level}\u0000${entry.module}`;
    const group: Group = byModule.get(key) ?? { level: entry.level, module: entry.module, names: [], aliased: new Map() };
    byModule.set(key, group);
    for (const name of entry.names) {
      if (name.alias !== '') group.aliased.set(`${name.name} as ${name.alias}`, name);
      else if (!group.names.some((known) => known.name === name.name)) group.names.push(name);
    }
  }
  return [...byModule.values()].flatMap(({ level, module, names, aliased }) => [
    ...(names.length > 0 ? [{ level, module, names: names.sort(compareMembers) }] : []),
    ...[...aliased.values()].map((name) => ({ level, module, names: [name] })),
  ]);
}

/** ruff's module key for a from-import: the furthest relative level first, the module, then the first name. */
const compareFrom = (left: FromStatement, right: FromStatement): number =>
  right.level - left.level ||
  (left.module === '' || right.module === '' ? Number(left.module !== '') - Number(right.module !== '') : compareModules(left.module, right.module)) ||
  compareMembers(left.names[0]!, right.names[0]!);

const compareStraight = (left: StraightImport, right: StraightImport): number =>
  compareModules(left.module, right.module) || compareAliases(left.alias, right.alias);

/**
 * Import lines as `ruff check --select I` (0.15.0, isort defaults) sorts them: sections, straight
 * imports before from-imports, plain names merged per module, each `as` import apart, relative
 * imports last. A comment or a form it cannot read throws instead of being dropped.
 */
export function formatPythonImports(lines: Iterable<string>): string {
  const { straight, from } = parseImports(lines);
  const sections: string[][] = Array.from({ length: SECTION_COUNT }, () => []);
  const seen = new Set<string>();
  for (const entry of [...straight].sort(compareStraight)) {
    const text = `import ${formatAlias({ name: entry.module, alias: entry.alias })}`;
    if (seen.has(text)) continue;
    seen.add(text);
    sections[pickSection(entry.module, 0)]!.push(text);
  }
  for (const statement of groupFrom(from).sort(compareFrom)) sections[pickSection(statement.module, statement.level)]!.push(renderFrom(statement));
  return sections
    .filter((section) => section.length > 0)
    .map((section) => section.join('\n'))
    .join('\n\n');
}

/**
 * `head(arg, arg)tail` as `ruff format` lays it out: on one line if it fits, else the arguments on one
 * indented line, else one argument per line with a trailing comma.
 */
export function wrapPythonCall(indent: string, head: string, args: string[], tail: string): string {
  const flat = `${indent}${head}${args.join(', ')}${tail}`;
  if (flat.length <= PYTHON_LINE_LENGTH || args.length === 0) return flat;
  const inner = `${indent}    ${args.join(', ')}`;
  if (inner.length <= PYTHON_LINE_LENGTH) return `${indent}${head}\n${inner}\n${indent}${tail}`;
  return `${indent}${head}\n${args.map((arg) => `${indent}    ${arg},`).join('\n')}\n${indent}${tail}`;
}
