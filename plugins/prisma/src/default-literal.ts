import type { Column } from '@genara-io/model';

// One SQL text in single quotes, a quote inside it doubled; refuses a cast or a call around it.
const TEXT_LITERAL = /^'((?:[^']|'')*)'$/;

const isJson = (text: string): boolean => {
  try {
    JSON.parse(text);
    return true;
  } catch {
    return false;
  }
};

/** A quoted default in Prisma's own words. Behind dbgenerated() Prisma takes it for a change of the column at every migration. */
export function buildLiteralDefault(column: Column): string | undefined {
  const text = TEXT_LITERAL.exec(column.default ?? '')?.[1]?.replaceAll("''", "'");
  if (text === undefined) return undefined;
  if (column.listType) return text === '{}' ? ' @default([])' : undefined;
  return column.type === 'text' || (column.type === 'jsonb' && isJson(text)) ? ` @default(${JSON.stringify(text)})` : undefined;
}
