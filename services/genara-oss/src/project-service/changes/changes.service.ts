import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class ChangesService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async changesStream(projectId: string): Promise<unknown> {
    return callCore('GET', ['project-service', projectId, 'changes', 'stream']);
  }
}
