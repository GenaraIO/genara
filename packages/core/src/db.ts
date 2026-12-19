import { PrismaLibSql } from '@prisma/adapter-libsql';
import { PrismaClient } from '../../../services/genara-oss/prisma/genara-db/generated/prisma/client';

// One client per process and file, shared by every Next bundle through the global; a changed URL (a test) gets its own.
const holder = globalThis as unknown as { genaraDb?: { url: string; client: PrismaClient } };

export const getDb = (): PrismaClient => {
  const url = process.env.GENARA_DB_DATABASE_URL ?? 'file:./data/genara-db.db';
  if (holder.genaraDb?.url !== url) holder.genaraDb = { url, client: new PrismaClient({ adapter: new PrismaLibSql({ url }) }) };
  return holder.genaraDb.client;
};
