import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { Injectable, Logger } from '@nestjs/common';
import { PrismaClient } from '../prisma/project-db/generated/prisma/client';
import { PrismaLibSql } from '@prisma/adapter-libsql';

// Read when Nest builds the service, not at import: the app may set the variable after this module loads.
const readUrl = (): string => process.env.PROJECT_DB_DATABASE_URL ?? 'file:./data/project-db.db';

@Injectable()
export class ProjectDbPrismaService extends PrismaClient {
  constructor() {
    const url = readUrl();
    if (url.startsWith('file:')) mkdirSync(dirname(url.slice('file:'.length)), { recursive: true });
    super({ adapter: new PrismaLibSql({ url }) });
  }

  async onModuleInit() {
    await this.$connect();
    const url = readUrl();
    if (!url.startsWith('file:')) return;
    // SQLite opens a file nobody migrated as an empty one; without this line the first query is the first to say so.
    const [tables] = await this.$queryRaw<{ count: bigint }[]>`SELECT count(*) AS count FROM sqlite_master WHERE type = 'table'`;
    if (Number(tables?.count) === 0) new Logger(ProjectDbPrismaService.name).error(`${url} has no tables, so every query fails: run "bun run db:migrate" first`);
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
