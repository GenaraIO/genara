import { PrismaLibSql } from '@prisma/adapter-libsql';
import { PrismaClient as HistoryClient } from '../../../services/genara-oss/prisma/history-db/generated/prisma/client';
import { PrismaClient as LocalClient } from '../../../services/genara-oss/prisma/local-db/generated/prisma/client';
import { PrismaClient } from '../../../services/genara-oss/prisma/project-db/generated/prisma/client';

type Clients = { 'project-db': PrismaClient; 'history-db': HistoryClient; 'local-db': LocalClient };
type Name = keyof Clients;

/** The variable that names the file of a database, as the SQLite plugin writes it: project-db has PROJECT_DB_DATABASE_URL. */
export const databaseUrlKey = (name: string): string => `${name.toUpperCase().replace(/-/g, '_')}_DATABASE_URL`;

/** Milliseconds a write waits for the one of another process: every genara command on this computer shares the files. */
export const LOCK_WAIT = 5_000;

// One client per process and file, shared by every Next bundle through the global; a changed URL (a test) gets its own.
const holder = globalThis as unknown as { genaraDbs?: Map<Name, { url: string; client: unknown }> };

function clientOf<N extends Name>(name: N, open: (adapter: PrismaLibSql) => Clients[N]): Clients[N] {
  const url = process.env[databaseUrlKey(name)] ?? `file:./data/${name}.db`;
  const clients = (holder.genaraDbs ??= new Map());
  const known = clients.get(name);
  if (known?.url === url) return known.client as Clients[N];
  const client = open(new PrismaLibSql({ url, timeout: LOCK_WAIT }));
  clients.set(name, { url, client });
  return client;
}

/** The model of every project: the database of project-service. */
export const getDb = (): PrismaClient => clientOf('project-db', (adapter) => new PrismaClient({ adapter }));

/** The history of the model: the database of history-service. Write to it through `transact` in history.ts. */
export const getHistoryDb = (): HistoryClient => clientOf('history-db', (adapter) => new HistoryClient({ adapter }));

/** What only this computer knows, the project folders and the local plugins: the database of local-service. */
export const getLocalDb = (): LocalClient => clientOf('local-db', (adapter) => new LocalClient({ adapter }));
