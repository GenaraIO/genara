import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { PurgedProject } from '../../dto/purged-project.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class PurgeService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async purgeProject(projectId: string): Promise<PurgedProject> {
    return callCore('DELETE', ['project-service', projectId, 'purge']);
  }
}
