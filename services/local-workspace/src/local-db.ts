import type { PrismaClient } from '../../genara-oss/prisma/project-db/generated/prisma/client';

/**
 * Opens the local database for one command: the data folder, the migrations, then the client.
 * Imported lazily so that a command without a database never loads the SQLite driver.
 */
export async function openLocalDb(): Promise<PrismaClient> {
  const [{ prepareData }, { getDb }] = await Promise.all([import('../../../packages/core/src/server/data'), import('../../../packages/core/src/db')]);
  await prepareData();
  return getDb();
}
