import { afterEach, describe, expect, it, spyOn } from 'bun:test';
import { run } from '../src/program.js';

type Schema = { title: string; properties: Record<string, { items?: { required?: string[]; properties: Record<string, { enum?: string[] }> } }> };

async function capture(argv: string[]): Promise<string> {
  const log = spyOn(console, 'log').mockImplementation(() => undefined);
  try {
    await run(argv);
    return log.mock.calls.map((call) => String(call[0])).join('\n');
  } finally {
    log.mockRestore();
  }
}

afterEach(() => {
  process.exitCode = 0;
});

describe('genara model schema', () => {
  it('prints one table as JSON Schema: the column fields the benchmark agent guessed at, and the allowed types', async () => {
    const schema = JSON.parse(await capture(['model', 'schema', 'tables'])) as Schema;
    expect(schema.title).toBe('one entry of tables');
    const column = schema.properties.columns!.items!;
    expect(column.required).toEqual(expect.arrayContaining(['id', 'name', 'type']));
    expect(column.properties.type!.enum).toEqual(expect.arrayContaining(['text', 'uuid', 'integer']));
    expect(Object.keys(schema.properties.foreignKeys!.items!.properties)).toEqual(expect.arrayContaining(['columnIds', 'targetTableId', 'targetColumnIds']));
  });

  it('takes the nouns of genara model and the keys of the specification, and lists the parts', async () => {
    expect(JSON.parse(await capture(['model', 'schema', 'data-types']))).toEqual(JSON.parse(await capture(['model', 'schema', 'dataTypes'])));
    const parts = JSON.parse(await capture(['model', 'schema', '--json'])) as string[];
    expect(parts).toEqual(expect.arrayContaining(['services', 'endpoints', 'data-types', 'fields', 'tables', 'databases']));
    expect(parts).not.toContain('name');
    expect(parts[0]).toBe('spec');
  });

  it('prints the whole specification file as one schema', async () => {
    const schema = JSON.parse(await capture(['model', 'schema', 'spec'])) as Schema & { required?: string[] };
    expect(schema.title).toBe('the specification');
    expect(Object.keys(schema.properties)).toEqual(expect.arrayContaining(['services', 'endpoints', 'dataTypes', 'fields', 'tables', 'databases', 'plugins', 'connections', 'flows', 'functions', 'actors', 'workloads']));
  });

  it('says in the help that a file for genara model apply is written in shorter forms', async () => {
    const stdout = spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      await run(['model', 'schema', '--help']);
      expect(stdout.mock.calls.map((call) => String(call[0])).join('')).toContain('its shorter forms are in `genara model apply --help`');
    } finally {
      stdout.mockRestore();
    }
  });

  it('answers the help of a kind of line with that kind alone, and of anything else with the whole language', async () => {
    const stdout = spyOn(process.stdout, 'write').mockImplementation(() => true);
    try {
      await run(['model', 'endpoint', '--help']);
      const kind = stdout.mock.calls.map((call) => String(call[0])).join('');
      expect(kind).toStartWith('endpoint = "endpoint" [ service ] method path');
      expect(kind).not.toContain('columntype');
      stdout.mockClear();
      await run(['model', '--help']);
      expect(stdout.mock.calls.map((call) => String(call[0])).join('')).toContain('columntype = ');
    } finally {
      stdout.mockRestore();
    }
  });

  it('refuses an unknown part with the list of parts', async () => {
    const errors = spyOn(console, 'error').mockImplementation(() => undefined);
    const stderr = spyOn(process.stderr, 'write').mockImplementation(() => true);
    try {
      await run(['model', 'schema', 'books']);
      expect(process.exitCode).toBe(2);
      expect([...errors.mock.calls, ...stderr.mock.calls].map((call) => String(call[0])).join('')).toContain('Name one of: spec, variables, data-types');
    } finally {
      errors.mockRestore();
      stderr.mockRestore();
    }
  });
});
