import type { Column, Table } from '@genara-io/model';
import { satisfies } from '@genara-io/plugin-sdk';

export type EnumValue = string | number;
export type EnumDefinition = { name: string; kind: 'string' | 'number'; members: { name: string; value: EnumValue }[]; keepsType?: boolean };
export type Enums = Record<string, EnumDefinition>;
// The pinned library predates enums: these two keys are what a column carries once it references one.
export type EnumColumn = Column & { enumId?: string; enumValues?: EnumValue[] };

/** How one column is written: as a Prisma enum, or as its plain scalar with the allowed values noted. */
export type EnumUse = { enumName?: string; members: Map<EnumValue, string>; note?: string; allowed: EnumValue[] };
export type EnumPlan = { blocks: string; useFor: (tableId: string, column: string) => EnumUse | undefined };

// Every line break, which would end the comment a note stands in.
const LINE_BREAK = /[\r\n\u2028\u2029]+/g;

// Word characters of a name: every run of anything else is a word break.
const WORD_BREAK = /[^A-Za-z0-9]+/;

// A Prisma identifier from free text: PascalCase words, a leading letter guaranteed.
function buildIdentifier(text: string, prefix: string): string {
  const joined = text
    .split(WORD_BREAK)
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join('');
  // A digit cannot start a Prisma name; an empty result gets the prefix alone.
  return /^[A-Za-z]/.test(joined) ? joined : `${prefix}${joined}`;
}

function pickName(base: string, taken: Set<string>): string {
  let name = base;
  for (let n = 1; taken.has(name); n++) name = n === 1 ? `${base}Enum` : `${base}Enum${n}`;
  taken.add(name);
  return name;
}

// A name Prisma takes as it stands: a letter, then letters, digits and underscores.
const PRISMA_NAME = /^[A-Za-z][A-Za-z0-9_]*$/;

// A member named like its value keeps that name: the client then speaks the stored value, as the API does.
function buildMemberNames(members: EnumDefinition['members']): Map<EnumValue, string> {
  const used = new Set<string>();
  const names = new Map<EnumValue, string>();
  for (const member of members) {
    const base = member.name === member.value && PRISMA_NAME.test(member.name) ? member.name : buildIdentifier(member.name, 'V');
    let name = base;
    for (let n = 2; used.has(name); n++) name = `${base}_${n}`;
    used.add(name);
    names.set(member.value, name);
  }
  return names;
}

function renderBlock(name: string, members: EnumDefinition['members'], names: Map<EnumValue, string>): string {
  const lines = members.map((member) => {
    const identifier = names.get(member.value)!;
    return `  ${identifier}${identifier === member.value ? '' : ` @map(${JSON.stringify(member.value)})`}\n`;
  });
  return `enum ${name} {\n${lines.join('')}}\n\n`;
}

/**
 * The Prisma enums of one database. A string enum becomes an `enum` block, shared by columns with the same
 * values; a number enum has no Prisma form, and a value such as `order.paid` would reach the code as `OrderPaid`:
 * their columns keep `Int` or `String`, and a note lists the allowed values.
 * Prisma has no CHECK attribute (`@check` fails `prisma validate`, 7.10.1), so the schema carries none; the migration adds a raw CHECK.
 */
export function planEnums(own: [string, Table][], enums: Enums, taken: Set<string>): EnumPlan {
  const uses = new Map<string, EnumUse>();
  const shared = new Map<string, EnumUse>();
  let blocks = '';

  for (const [tableId, table] of own) {
    for (const column of table.columns as EnumColumn[]) {
      const definition = column.enumId === undefined ? undefined : enums[column.enumId];
      if (!definition) continue;
      const allowed = column.enumValues === undefined ? definition.members : definition.members.filter((member) => column.enumValues!.includes(member.value));
      const key = `${tableId}\u0000${column.name}`;

      const values = allowed.map((member) => member.value);
      if (definition.kind === 'number' || (!definition.keepsType && values.some((value) => !PRISMA_NAME.test(String(value))))) {
        uses.set(key, { members: new Map(), note: `allowed values: ${values.join(', ').replace(LINE_BREAK, ' ')}`, allowed: values });
        continue;
      }
      const signature = `${column.enumId}\u0000${allowed.map((member) => member.value).join('\u0000')}`;
      let use = shared.get(signature);
      if (!use) {
        const whole = allowed.length === definition.members.length;
        const base = whole ? buildIdentifier(definition.name, 'Enum') : `${buildIdentifier(table.name, 'T')}${buildIdentifier(column.name, 'C')}`;
        const enumName = pickName(base, taken);
        const members = buildMemberNames(allowed);
        use = { enumName, members, allowed: values };
        blocks += renderBlock(enumName, allowed, members);
        shared.set(signature, use);
      }
      uses.set(key, use);
    }
  }
  return { blocks, useFor: (tableId, column) => uses.get(`${tableId}\u0000${column}`) };
}

// One pair of single quotes around the text, as SQL writes a string default.
const QUOTED_TEXT = /^'(.*)'$/;
const readBare = (value: string): string => (QUOTED_TEXT.exec(value)?.[1] ?? value).replaceAll("''", "'");

/** The member a column default names: the stored value, with or without SQL quotes. */
export const findDefaultMember = (use: EnumUse, value: string): string | undefined => use.members.get(readBare(value));

/** The allowed text a column default names, with or without SQL quotes. */
export const findDefaultText = (use: EnumUse, value: string): string | undefined => (use.allowed.includes(readBare(value)) ? readBare(value) : undefined);

// The versions from which a string enum with a value Prisma cannot name is a text column with a CHECK, in the SQL and in every client.
const TEXT_ENUMS_SINCE = { 'genara/postgresql': '2.24.0', 'genara/prisma': '4.38.0', 'genara/sqlalchemy': '0.17.0' };

/** The enums, each a type of the database whatever its values are. */
export const keepEnumTypes = (enums: Enums): Enums => Object.fromEntries(Object.entries(enums).map(([id, definition]) => [id, { ...definition, keepsType: true }]));

type Pins = { plugins?: { id: string; version?: string }[]; enums?: Enums };

/**
 * The enums of a spec as the plugins it pins write them. One older plugin keeps every enum a type of the database, so SQL and
 * clients agree, and the step that lifts the last of them finds the difference and writes the migration.
 */
export function readEnums(plugins: { get(id: string): { artifactId?: string } | undefined }, spec: unknown): Enums {
  const { plugins: pins = [], enums = {} } = spec as Pins;
  const isOlder = Object.entries(TEXT_ENUMS_SINCE).some(([id, since]) => {
    const version = pins.find((pin) => pin.id === id || pin.id === plugins.get(id)?.artifactId)?.version;
    return version !== undefined && !satisfies(version, `>=${since}`);
  });
  return isOlder ? keepEnumTypes(enums) : enums;
}
