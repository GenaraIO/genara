import { describe, expect, test } from 'bun:test';
import { MemoryStore } from '@genara-io/engine';
import { actor, connectionsOf, ep, runStack, stubSpec } from '@genara-io/plugin-testing';
import type { ProjectSpecification } from '@genara-io/model';
import ts from 'typescript';
import { listPluginIds, loadStack } from './catalog';
import { CONFORMANCE_SPEC } from './conformance-spec';

// Free text from a spec is data, never code (CWE-94, CWE-116), and no plugin writes outside the project (CWE-22).
// Every text below tries to leave the comment, string or line it lands in; "pwned" marks what must never become code.
const BREAKOUT = [
  'end */ pwned_ts_comment(); /* again',
  '""" pwned_py_docstring() """',
  "' + pwned_quote() + '",
  '` + pwned_template() + ` ${pwned_interpolation()}',
  'line\npwned_line: 1\nPWNED_ENV=1',
  '# pwned_hash \\',
  '</script><!-- pwned_html -->',
  '\\u002a\\u002f pwned_java_unicode(); \\u000a pwned_java_line();',
].join(' ');

const withText = <T extends Record<string, unknown>>(entries: Record<string, T>, keys: string[]): Record<string, T> =>
  Object.fromEntries(Object.entries(entries).map(([id, entry]) => [id, { ...entry, ...Object.fromEntries(keys.map((key) => [key, BREAKOUT])) }]));

type SpecTables = Record<string, Record<string, Record<string, unknown>>>;
const base = CONFORMANCE_SPEC as unknown as SpecTables & { description?: string };

const HOSTILE_SPEC = {
  ...base,
  description: BREAKOUT,
  services: withText(base.services!, ['description']),
  dataTypes: withText(base.dataTypes!, ['description']),
  fields: {
    ...withText(base.fields!, ['description']),
    // A regex is user text that lands inside a string literal: quotes and parentheses must stay in the string.
    'f-pattern': {
      id: 'f-pattern',
      name: 'code',
      parentDataTypeId: 'dt-trace',
      dataTypeId: 'dt-string',
      isRequired: false,
      constraints: { pattern: '^[a-z]*"); pwned_pattern(); ("$' },
    },
  },
  endpoints: { ...withText(base.endpoints!, ['description']), 'e-8': { ...base.endpoints!['e-8']!, denyAll: true } },
  variables: withText(base.variables!, ['description', 'value']),
  // Callers with the edgiest role name the spec allows, so each guard writes its code into the checked files. No service
  // and no World caller: each is a network edge, which genara/docker-compose refuses without acknowledgeDowngrade.
  actors: {
    edgy: { name: 'Billing admin', identity: { kind: 'role', role: 'billing.admin-2' } },
    signed: { name: 'Signed in', identity: { kind: 'authenticated' } },
  },
  connections: connectionsOf([actor('edgy'), ep('e-1')], [actor('signed'), ep('e-3')]),
} as unknown as ProjectSpecification;

type RenderedFile = { path: string; text: string };

async function renderStack(id: string): Promise<{ files: RenderedFile[]; errors: unknown[] }> {
  const store = new MemoryStore();
  const services = Object.keys(base.services!).map((serviceId) => ({ id: serviceId }));
  const result = await runStack(store, { plugins: await loadStack(id), services, spec: stubSpec(), specData: HOSTILE_SPEC });
  return { files: store.list().map((path) => ({ path, text: store.read(path) ?? '' })), errors: result.errors };
}

// A path that leaves the project: absolute, a drive letter, a parent step, a backslash or a NUL.
const UNSAFE_PATH = /^(?:\/|[A-Za-z]:)|(?:^|\/)\.\.(?:\/|$)|\\|\0/;

const findUnsafePaths = (files: RenderedFile[]): string[] => files.filter((file) => UNSAFE_PATH.test(file.path)).map((file) => file.path);

// The marker as a word of its own: "pwned_…" or "PWNED_…", the way an injected identifier or key starts.
const MARKER = /\bpwned_|\bPWNED_/;

/** TypeScript that does not parse, or a marker that left its comment or string and became a token of code. */
function findTypeScriptBreakouts(file: RenderedFile): string[] {
  const isJsx = file.path.endsWith('.tsx');
  const output = ts.transpileModule(file.text, {
    fileName: file.path,
    reportDiagnostics: true,
    compilerOptions: { target: ts.ScriptTarget.ES2022, jsx: ts.JsxEmit.Preserve },
  });
  const syntax = (output.diagnostics ?? []).map((entry) => `${file.path}: ${ts.flattenDiagnosticMessageText(entry.messageText, ' ')}`);
  const scanner = ts.createScanner(ts.ScriptTarget.ES2022, true, isJsx ? ts.LanguageVariant.JSX : ts.LanguageVariant.Standard, file.text);
  const injected: string[] = [];
  for (let token = scanner.scan(); token !== ts.SyntaxKind.EndOfFileToken; token = scanner.scan()) {
    if (token === ts.SyntaxKind.Identifier && MARKER.test(scanner.getTokenText())) injected.push(`${file.path}: code token ${scanner.getTokenText()}`);
  }
  return [...syntax, ...injected];
}

// Reads JSON [{path, text}] on stdin; prints what does not compile and every NAME token that carries the marker.
const PYTHON_CHECK = `
import ast, io, json, re, sys, tokenize
marker = re.compile(r"\\bpwned_|\\bPWNED_")
problems = []
for entry in json.load(sys.stdin):
    try:
        ast.parse(entry["text"], entry["path"])
    except SyntaxError as error:
        problems.append(f"{entry['path']}: {error.msg} at line {error.lineno}")
        continue
    for token in tokenize.generate_tokens(io.StringIO(entry["text"]).readline):
        if token.type == tokenize.NAME and marker.search(token.string):
            problems.append(f"{entry['path']}: code token {token.string}")
print(json.dumps(problems))
`;

function findPythonBreakouts(files: RenderedFile[]): string[] {
  if (files.length === 0) return [];
  if (Bun.which('python3') === null) throw new Error('python3 is not on PATH; utils/plugin-werkzeuge.sh installs it in CI');
  const run = Bun.spawnSync(['python3', '-c', PYTHON_CHECK], { stdin: Buffer.from(JSON.stringify(files)) });
  if (run.exitCode !== 0) throw new Error(run.stderr.toString());
  return JSON.parse(run.stdout.toString()) as string[];
}

// A \\uXXXX that javac would decode: a backslash after an even run of backslashes (JLS §3.3), then u and four hex digits.
const UNICODE_ESCAPE = /(?<!\\)(?:\\\\)*\\u+[0-9A-Fa-f]{4}/;

/** Java source with comments, strings, text blocks and char literals blanked: what is left is code. */
function stripJavaLiterals(text: string): string {
  let code = '';
  let index = 0;
  while (index < text.length) {
    const rest = text.slice(index);
    const close = rest.startsWith('/*') ? rest.indexOf('*/', 2) + 2
      : rest.startsWith('//') ? (rest.indexOf('\n') + 1 || rest.length)
      : rest.startsWith('"""') ? rest.indexOf('"""', 3) + 3
      : rest[0] === '"' || rest[0] === "'" ? findQuoteEnd(rest)
      : 0;
    if (close <= 0) {
      code += text[index];
      index += 1;
      continue;
    }
    code += ' ';
    index += close;
  }
  return code;
}

/** Length of a "…" or '…' literal at the start of the text, escapes included. */
function findQuoteEnd(text: string): number {
  for (let index = 1; index < text.length; index += 1) {
    if (text[index] === '\\') index += 1;
    else if (text[index] === text[0] || text[index] === '\n') return index + 1;
  }
  return text.length;
}

function findJavaBreakouts(file: RenderedFile): string[] {
  const escaped = UNICODE_ESCAPE.test(file.text) ? [`${file.path}: a \\u escape javac would decode`] : [];
  const injected = MARKER.test(stripJavaLiterals(file.text)) ? [`${file.path}: code token from injected text`] : [];
  return [...escaped, ...injected];
}

/** Go source with comments, interpreted and raw strings and rune literals blanked: what is left is code. */
function stripGoLiterals(text: string): string {
  let code = '';
  let index = 0;
  while (index < text.length) {
    const rest = text.slice(index);
    const close = rest.startsWith('/*') ? rest.indexOf('*/', 2) + 2
      : rest.startsWith('//') ? (rest.indexOf('\n') + 1 || rest.length)
      : rest[0] === '`' ? rest.indexOf('`', 1) + 1
      : rest[0] === '"' || rest[0] === "'" ? findQuoteEnd(rest)
      : 0;
    if (close <= 0) {
      code += text[index];
      index += 1;
      continue;
    }
    code += ' ';
    index += close;
  }
  return code;
}

const findGoBreakouts = (file: RenderedFile): string[] =>
  MARKER.test(stripGoLiterals(file.text)) ? [`${file.path}: code token from injected text`] : [];

// Formats where one line is one statement or key: an injected line starts with the marker.
const LINE_FORMATS = /(?:^|\/)(?:\.env[^/]*|Dockerfile[^/]*|[^/]+\.(?:ya?ml|toml|ini|cfg|sql|prisma|sh|properties|tf|hcl))$/;

const findInjectedLines = (file: RenderedFile): string[] =>
  file.text
    .split('\n')
    .filter((line) => /^\s*(?:-\s*)?(?:pwned_|PWNED_)/.test(line))
    .map((line) => `${file.path}: injected line ${line.trim()}`);

function findJsonBreakouts(file: RenderedFile): string[] {
  try {
    JSON.parse(file.text);
    return [];
  } catch {
    return [`${file.path}: not valid JSON`];
  }
}

/** Every way the rendered files let the hostile text out of its place. */
function collectBreakouts(files: RenderedFile[]): string[] {
  const typescript = files.filter((file) => /\.(?:c|m)?tsx?$/.test(file.path)).flatMap(findTypeScriptBreakouts);
  const python = findPythonBreakouts(files.filter((file) => file.path.endsWith('.py')));
  const json = files.filter((file) => file.path.endsWith('.json')).flatMap(findJsonBreakouts);
  const java = files.filter((file) => file.path.endsWith('.java')).flatMap(findJavaBreakouts);
  const go = files.filter((file) => file.path.endsWith('.go')).flatMap(findGoBreakouts);
  const lines = files.filter((file) => LINE_FORMATS.test(file.path)).flatMap(findInjectedLines);
  return [...typescript, ...python, ...json, ...java, ...go, ...lines].sort();
}

// Syntax errors a plugin writes today for valid spec names; only a syntax error in the named files is tolerated.
// An injected token or line still fails. The entry goes once fixed.
const KNOWN_INVALID_NAMES: Record<string, { reason: string; files: string[] }> = {};

// A finding that injected text causes: never tolerated.
const INJECTION = /code token|injected line|not valid JSON/;

const isTolerated = (id: string, finding: string): boolean =>
  !INJECTION.test(finding) && (KNOWN_INVALID_NAMES[id]?.files ?? []).some((file) => finding.startsWith(`${file}: `));

const pluginIds = listPluginIds();

describe('a hostile spec stays data in every plugin output', () => {
  test('the catalog has plugins to render', () => {
    expect(pluginIds.length).toBeGreaterThan(0);
  });

  test.each(pluginIds)('%s: renders the hostile spec without an error, into files inside the project', async (id) => {
    const { files, errors } = await renderStack(id);
    expect(errors).toEqual([]);
    expect(files.length).toBeGreaterThan(0);
    expect(findUnsafePaths(files)).toEqual([]);
  });

  test.each(pluginIds)('%s: no text leaves its comment, string or line', async (id) => {
    const { files } = await renderStack(id);
    expect(collectBreakouts(files).filter((finding) => !isTolerated(id, finding))).toEqual([]);
  });

  test('lists no plugin with invalid names once it writes valid code', async () => {
    const fixed: string[] = [];
    for (const id of Object.keys(KNOWN_INVALID_NAMES)) {
      const { files } = await renderStack(id);
      if (!collectBreakouts(files).some((finding) => isTolerated(id, finding))) fixed.push(id);
    }
    expect(fixed).toEqual([]);
  });
});
