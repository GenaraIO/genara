import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { DuplicateProject } from '../../dto/duplicate-project.dto';
import type { DuplicatedProject } from '../../dto/duplicated-project.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class DuplicateService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async duplicateProject(
    projectId: string,
    body: DuplicateProject,
  ): Promise<DuplicatedProject> {
    return callCore('POST', ['project-service', projectId, 'duplicate'], { body });
  }
}
