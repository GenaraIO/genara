import { readFileSync } from 'node:fs';
import { CliError } from '../errors';
import { isJson, printOutput, writeLine, type Flags } from '../output';
import { formatCommandHelp, COMMAND_SPECS } from '../help';
import { openToolLink, type LinkOptions, type ToolLink } from '../tool-link';
import { parseJsonOrToon } from '../../../src/modeling/parse-json-or-toon';

/** The slice of JSON Schema the tools' input schemas use. */
export type JsonSchema = {
  type?: string | string[];
  properties?: Record<string, JsonSchema>;
  required?: string[];
  description?: string;
  enum?: unknown[];
  items?: JsonSchema;
  anyOf?: JsonSchema[];
  oneOf?: JsonSchema[];
  default?: unknown;
};

export type ToolInfo = { name: string; title?: string; description?: string; inputSchema: JsonSchema };

/** The one kind a field takes: its type, the first non-null of several, or the first branch of a union; string when unsaid. */
export function readKind(schema: JsonSchema): string {
  if (typeof schema.type === 'string') return schema.type;
  if (Array.isArray(schema.type)) return schema.type.find((entry) => entry !== 'null') ?? 'string';
  const branch = (schema.anyOf ?? schema.oneOf)?.find((entry) => entry.type !== 'null');
  return branch ? readKind(branch) : 'string';
}

// A dashed option name as its camelCase field: project-id -> projectId.
const DASH_LETTER = /-([a-z])/g;

export const toFieldName = (option: string): string => option.replace(DASH_LETTER, (_, letter: string) => letter.toUpperCase());

const parseJsonText = (text: string, what: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    throw new CliError('usage', `${what} is not JSON: ${text.length > 60 ? `${text.slice(0, 60)}…` : text}`, 'Give the value as JSON, e.g. \'["a","b"]\' or \'{"name":"x"}\'.');
  }
};

/** One option value as the field's kind: numbers and booleans parsed, lists and objects from JSON (a bare list splits on commas). */
export function coerceField(name: string, schema: JsonSchema, value: unknown): unknown {
  const kind = readKind(schema);
  if (value === true && kind !== 'boolean') throw new CliError('missing_value', `--${name} needs a value`, `See the field list in \`genara tool <name> --help\`.`);
  const text = String(value);
  if (kind === 'boolean') return value === true || text === 'true' ? true : text === 'false' ? false : parseJsonText(text, `--${name}`);
  if (kind === 'number' || kind === 'integer') {
    const parsed = Number(text);
    if (text.trim() === '' || Number.isNaN(parsed)) throw new CliError('usage', `--${name} needs a number, got "${text}"`);
    return parsed;
  }
  if (kind === 'object') return parseJsonText(text, `--${name}`);
  if (kind === 'array') return text.trimStart().startsWith('[') ? parseJsonText(text, `--${name}`) : text.split(',').map((entry) => entry.trim()).filter(Boolean);
  return text;
}

const GLOBAL_FLAGS = new Set(['json', 'yes', 'quiet', 'no-color', 'help', 'tool', 'input']);

/** The argument object of a call: --input (JSON or @file) first, then every --field, each in the kind its schema says. */
export function buildToolArguments(schema: JsonSchema, flags: Flags, readFile: (file: string) => string = (file) => readFileSync(file, 'utf8')): Record<string, unknown> {
  const fields = schema.properties ?? {};
  const input = typeof flags.input === 'string' ? flags.input : undefined;
  const base = input === undefined ? {} : parseJsonText(input.startsWith('@') ? readFile(input.slice(1)) : input, '--input');
  if (typeof base !== 'object' || base === null || Array.isArray(base)) throw new CliError('usage', '--input must be a JSON object');
  const args: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [option, value] of Object.entries(flags)) {
    if (GLOBAL_FLAGS.has(option)) continue;
    const name = toFieldName(option);
    const field = fields[name];
    if (!field) throw new CliError('unknown_option', `unknown field --${option}`, `This tool takes: ${Object.keys(fields).join(', ') || 'no fields'}. See \`genara tool <name> --help\`.`);
    args[name] = coerceField(option, field, value);
  }
  const missing = (schema.required ?? []).filter((name) => args[name] === undefined);
  if (missing.length > 0) throw new CliError('usage', `missing ${missing.map((name) => `--${name}`).join(', ')}`, `See \`genara tool <name> --help\`.`);
  return args;
}

const describeKind = (schema: JsonSchema): string => {
  const kind = readKind(schema);
  if (schema.enum) return schema.enum.map(String).join('|');
  if (kind === 'array') return `JSON list${schema.items ? ` of ${readKind(schema.items)}` : ''}`;
  if (kind === 'object') return 'JSON object';
  return kind;
};

/** Help for one tool: purpose, usage, every field with kind and whether it is required. */
export function formatToolHelp(tool: ToolInfo, details?: string): string {
  const fields = Object.entries(tool.inputSchema.properties ?? {});
  const required = new Set(tool.inputSchema.required ?? []);
  const usage = [`genara tool ${tool.name}`, ...fields.filter(([name]) => required.has(name)).map(([name]) => `--${name} <${describeKind(tool.inputSchema.properties![name]!)}>`), '[options]'].join(' ');
  return [
    `genara tool ${tool.name}${tool.title ? `: ${tool.title}` : ''}`,
    '',
    tool.description ?? '',
    '',
    `Usage: ${usage}`,
    '',
    'Fields:',
    ...(fields.length === 0 ? ['  (none)'] : fields.map(([name, field]) => `  --${name} <${describeKind(field)}>`.padEnd(40) + `${required.has(name) ? '' : '(optional) '}${field.description ?? ''}`.trimEnd())),
    '',
    'Options:',
    '  --input <json|@file>        The arguments as one JSON object; --field options override its fields.',
    '  --json                      Print the answer as JSON.',
    ...(details ? ['', details] : []),
  ].join('\n');
}

/** The list line of every tool: name and title. */
export const formatToolList = (tools: ToolInfo[]): string[] => tools.map((tool) => `  ${tool.name.padEnd(30)}${tool.title ?? ''}`.trimEnd());

const readText = (result: { content?: unknown }): string =>
  (Array.isArray(result.content) ? result.content : [])
    .map((block: { type?: string; text?: string }) => (block.type === 'text' ? (block.text ?? '') : `[${block.type ?? 'content'}]`))
    .join('\n');

/** The answer for --json: structuredContent when the tool gave one, else its text parsed as JSON or TOON (the tools answer TOON when shorter), else { text }. */
export function readToolAnswer(result: { content?: unknown; structuredContent?: unknown }): unknown {
  if (result.structuredContent !== undefined) return result.structuredContent;
  const text = readText(result);
  try {
    return parseJsonOrToon(text);
  } catch {
    return { text };
  }
}

export type ToolCommandOptions = LinkOptions & { link?: ToolLink; readFile?: (file: string) => string };

/** `genara tool list`, `genara tool <name> --help`, `genara tool <name> --field value …`. */
export async function toolCommand(flags: Flags, options: ToolCommandOptions = {}): Promise<void> {
  const name = typeof flags.tool === 'string' ? flags.tool : undefined;
  if (name === undefined || (name === 'list' && flags.help === true)) {
    writeLine(formatCommandHelp(COMMAND_SPECS.find((spec) => spec.name === 'tool')!));
    return;
  }
  const link = options.link ?? (await openToolLink(options));
  try {
    const tools = (await link.client.listTools()).tools as ToolInfo[];
    if (name === 'list') {
      printOutput(flags, tools.map((tool) => ({ name: tool.name, title: tool.title ?? null, description: tool.description ?? null })), formatToolList(tools), { data: true });
      return;
    }
    const tool = tools.find((entry) => entry.name === name);
    if (!tool) throw new CliError('unknown_command', `no tool called ${name}`, 'Run `genara tool list` for all tools.');
    if (flags.help === true) {
      // The long text, when the server has one: the help tool answers with it.
      const details = tools.some((entry) => entry.name === 'help') ? readText(await link.client.callTool({ name: 'help', arguments: { topic: name } })) : '';
      writeLine(formatToolHelp(tool, details.trim() === '' || details.includes('no long help') ? undefined : details.trim()));
      return;
    }
    const result = await link.client.callTool({ name, arguments: buildToolArguments(tool.inputSchema, flags, options.readFile) });
    const text = readText(result);
    if (result.isError) throw new CliError('tool_error', text.trim() || `${name} refused the call`);
    if (isJson(flags)) printOutput(flags, readToolAnswer(result), []);
    else writeLine(text);
  } finally {
    if (!options.link) await link.close();
  }
}
