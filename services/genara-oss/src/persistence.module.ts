import { Global, Module } from '@nestjs/common';
import { HistoryDbPrismaService } from './history-db.prisma.service';
import { LocalDbPrismaService } from './local-db.prisma.service';
import { ProjectDbPrismaService } from './project-db.prisma.service';

@Global()
@Module({
  providers: [HistoryDbPrismaService, LocalDbPrismaService, ProjectDbPrismaService],
  exports: [HistoryDbPrismaService, LocalDbPrismaService, ProjectDbPrismaService],
})
export class PersistenceModule {}
