import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { ProjectGraphResponse } from '../../dto/project-graph-response.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class GraphService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async getProjectGraph(projectId: string): Promise<ProjectGraphResponse> {
    return callCore('GET', ['project-service', projectId, 'graph']);
  }
}
