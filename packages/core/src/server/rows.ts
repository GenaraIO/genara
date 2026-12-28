import type { Client, InValue } from '@libsql/client';

export type Row = Record<string, unknown>;

export const readRows = async (client: Client, sql: string, ...args: InValue[]): Promise<Row[]> => (await client.execute({ sql, args })).rows as unknown as Row[];

/** The value of a JSON column; the fallback when it holds none or a broken one. */
export const parseJson = (value: unknown, fallback: unknown): unknown => {
  if (typeof value !== 'string') return value ?? fallback;
  try {
    return JSON.parse(value);
  } catch {
    return fallback;
  }
};
