import type { Column, Table } from '@genara-io/model';


export type EnumValue = string | number;
export type EnumDefinition = { name: string; kind: 'string' | 'number'; members: { name: string; value: EnumValue }[] };
export type Enums = Record<string, EnumDefinition>;
// The pinned library predates enums: these two keys are what a column carries once it references one.
export type EnumColumn = Column & { enumId?: string; enumValues?: EnumValue[] };

/** How one column is written: as a Prisma enum, or as its plain scalar with the allowed values noted. */
export type EnumUse = { enumName?: string; members: Map<EnumValue, string>; note?: string };
export type EnumPlan = { blocks: string; useFor: (tableId: string, column: string) => EnumUse | undefined };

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
  // The result starts with a letter.
  return /^[A-Za-z]/.test(joined) ? joined : `${prefix}${joined}`;
}

function pickName(base: string, taken: Set<string>): string {
  let name = base;
  for (let n = 1; taken.has(name); n++) name = n === 1 ? `${base}Enum` : `${base}Enum${n}`;
  taken.add(name);
  return name;
}

function buildMemberNames(members: EnumDefinition['members']): Map<EnumValue, string> {
  const used = new Set<string>();
  const names = new Map<EnumValue, string>();
  for (const member of members) {
    const base = buildIdentifier(member.name, 'V');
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
 * values; a number enum has no Prisma form, so its column keeps `Int` and a note lists the allowed values.
 * Prisma has no CHECK attribute (`@check` fails `prisma validate`, 7.10.1), so no constraint is written.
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

      if (definition.kind === 'number') {
        uses.set(key, { members: new Map(), note: `allowed values: ${allowed.map((member) => member.value).join(', ')}` });
        continue;
      }
      const signature = `${column.enumId}\u0000${allowed.map((member) => member.value).join('\u0000')}`;
      let use = shared.get(signature);
      if (!use) {
        const whole = allowed.length === definition.members.length;
        const base = whole ? buildIdentifier(definition.name, 'Enum') : `${buildIdentifier(table.name, 'T')}${buildIdentifier(column.name, 'C')}`;
        const enumName = pickName(base, taken);
        const members = buildMemberNames(allowed);
        use = { enumName, members };
        blocks += renderBlock(enumName, allowed, members);
        shared.set(signature, use);
      }
      uses.set(key, use);
    }
  }
  return { blocks, useFor: (tableId, column) => uses.get(`${tableId}\u0000${column}`) };
}

// Own copy of the databases plugin's table and enum planning (a plugin imports no other plugin's code);
// a catalog-checks test holds both copies byte-equal.
type Tables = Record<string, Table>;

// Splits a snake_case table name into PascalCase words: "order_item" → "OrderItem".
export const modelName = (table: string): string =>
  table
    // A run of underscores is one word break.
    .split(/_+/)
    .filter(Boolean)
    .map((part) => part[0]!.toUpperCase() + part.slice(1))
    .join('') || 'Table';

/** The tables of one database with their ids, sorted by name: the order models and enum names are picked in. */
export const listOwnTables = (databaseId: string, tables: Tables): [string, Table][] =>
  Object.entries(tables)
    .filter(([, table]) => table.databaseId === databaseId)
    .sort(([, a], [, b]) => a.name.localeCompare(b.name));

/** The enums of one database as Prisma names them: `prisma migrate` creates each PostgreSQL enum type under that name. */
export function planDatabaseEnums(databaseId: string, tables: Tables, enums: Enums = {}): EnumPlan {
  const own = listOwnTables(databaseId, tables);
  // Prisma keeps models and enums in one namespace.
  return planEnums(own, enums, new Set(own.map(([, table]) => modelName(table.name))));
}
