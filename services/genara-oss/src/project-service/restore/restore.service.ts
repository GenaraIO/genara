import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class RestoreService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async restoreProject(projectId: string): Promise<unknown> {
    return callCore('POST', ['project-service', projectId, 'restore']);
  }
}
