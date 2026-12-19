import type { PrismaClient } from '../../../services/genara-oss/prisma/genara-db/generated/prisma/client';

/**
 * Opens the local database for one command: the data folder, the migrations, then the client.
 * Imported lazily so that a command without a database never loads the SQLite driver.
 */
export async function openLocalDb(): Promise<PrismaClient> {
  const [{ DATABASES, prepareData }, { getDb }] = await Promise.all([import('../../../packages/core/src/server/data'), import('../../../packages/core/src/db')]);
  await prepareData(DATABASES);
  return getDb();
}
