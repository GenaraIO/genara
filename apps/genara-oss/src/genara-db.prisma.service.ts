import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Injectable } from '@nestjs/common';
import { PrismaClient } from '../prisma/genara-db/generated/prisma/client';
import { PrismaLibSql } from '@prisma/adapter-libsql';

// Read when Nest builds the service, not at import: the app may set the variable after this module loads.
const readUrl = (): string => process.env.GENARA_DB_DATABASE_URL ?? process.env.DATABASE_URL ?? 'file:./data/genara-db.db';

@Injectable()
export class GenaraDbPrismaService extends PrismaClient {
  constructor() {
    const url = readUrl();
    if (url.startsWith('file:')) mkdirSync(dirname(url.slice('file:'.length)), { recursive: true });
    super({ adapter: new PrismaLibSql({ url }) });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
