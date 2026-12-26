import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import { HistoryDbPrismaService } from '../../history-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class ChangesService {
  constructor(private readonly historyDbPrisma: HistoryDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async changesStream(projectId: string): Promise<unknown> {
    return callCore('GET', ['history-service', projectId, 'changes', 'stream']);
  }
}
