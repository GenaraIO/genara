import { Global, Module } from '@nestjs/common';
import { GenaraDbPrismaService } from './genara-db.prisma.service';

@Global()
@Module({
  providers: [GenaraDbPrismaService],
  exports: [GenaraDbPrismaService],
})
export class PersistenceModule {}
