import { describe, expect, it } from 'bun:test';
import { MemoryStore } from '@genara-io/engine';
import { assertDeterministic, runStack, withDatabase } from '@genara-io/plugin-testing';
import { MINI_SPEC } from '@genara-io/plugin-testing/mini-spec';
import type { ProjectSpecification } from '@genara-io/model';
import { appendEnvKeys } from '../src/apply';
import { ENUMS, SPEC, stack, TABLES } from './fixtures';

async function render(specData: ProjectSpecification = SPEC): Promise<MemoryStore> {
  const store = new MemoryStore();
  const result = await runStack(store, stack(specData));
  if (result.errors.length > 0) throw new Error(result.errors.join('\n'));
  return store;
}

describe('io.genara.sqlalchemy', () => {
  it('writes the models, the session module, the requirements and the connection key', async () => {
    const store = await render();
    expect(store.read('services/billing-api/app/db/orders.py')).toContain('class OrderLine(Base):');
    expect(store.read('services/billing-api/app/db/__init__.py')).toContain('"orders": "DATABASE_URL",');
    expect(store.read('services/billing-api/app/db/__init__.py')).toContain('async def get_orders_session()');
    expect(store.read('services/billing-api/requirements.txt')).toContain('sqlalchemy[asyncio]>=2.0,<3\n');
    expect(store.read('services/billing-api/requirements.txt')).toContain('asyncpg>=0.30,<1\n');
    expect(store.read('services/billing-api/.env-example')).toContain('\nDATABASE_URL=\n');
  });

  it('gives each of several databases its own key and module', async () => {
    const store = await render({ ...withDatabase(SPEC, 'svc-api', 'audit-log'), tables: TABLES, enums: ENUMS } as unknown as ProjectSpecification);
    const session = store.read('services/billing-api/app/db/__init__.py')!;
    expect(session).toContain('"orders": "ORDERS_DATABASE_URL",');
    expect(session).toContain('"audit_log": "AUDIT_LOG_DATABASE_URL",');
    expect(store.read('services/billing-api/app/db/audit_log.py')).toContain('class Base(DeclarativeBase):');
    expect(store.read('services/billing-api/.env-example')).toContain('\nAUDIT_LOG_DATABASE_URL=\nORDERS_DATABASE_URL=\n');
  });

  it('fails the export on a default it would have to write as raw SQL', async () => {
    const tables = structuredClone(TABLES) as unknown as Record<string, { columns: { name: string; default?: string }[] }>;
    tables['t-line']!.columns.find((column) => column.name === 'price')!.default = '0); CREATE TABLE pwned (id int); --';
    const result = await runStack(new MemoryStore(), stack({ ...SPEC, tables } as unknown as ProjectSpecification));
    expect(result.errors.join('\n')).toContain('order_line.price: the default "0); CREATE TABLE pwned (id int); --" is no SQL literal');
  });

  it('writes nothing for a service without a database', async () => {
    const store = await render(MINI_SPEC);
    expect(store.list().filter((path) => path.includes('/app/db/'))).toEqual([]);
    expect(store.read('services/billing-api/requirements.txt')).not.toContain('sqlalchemy');
  });

  it('is deterministic', async () => {
    await assertDeterministic(stack());
  });

  it('adds a key that only ends another key of .env-example, and nothing that is there', () => {
    expect(appendEnvKeys('ORDERS_DATABASE_URL=x', ['DATABASE_URL'])).toBe('ORDERS_DATABASE_URL=x\nDATABASE_URL=\n');
    expect(appendEnvKeys('# DATABASE_URL=\n', ['DATABASE_URL'])).toBe('# DATABASE_URL=\nDATABASE_URL=\n');
    expect(appendEnvKeys('A=1\n  DATABASE_URL=postgres://x\n', ['DATABASE_URL'])).toBe('A=1\n  DATABASE_URL=postgres://x\n');
  });
});
