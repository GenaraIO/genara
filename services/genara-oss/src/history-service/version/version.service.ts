import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { HistoryListVersionsResponse } from '../../dto/history-list-versions-response.dto';
import type { HistoryVersionQuery } from '../../dto/history-version-query.dto';
import { HistoryDbPrismaService } from '../../history-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class VersionService {
  constructor(private readonly historyDbPrisma: HistoryDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async getVersion(
    query: HistoryVersionQuery,
  ): Promise<HistoryListVersionsResponse> {
    return callCore('GET', ['history-service', 'version'], { query });
  }
}
