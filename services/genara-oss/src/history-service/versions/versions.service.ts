import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { HistoryListVersionsResponse } from '../../dto/history-list-versions-response.dto';
import type { HistoryVersionsQuery } from '../../dto/history-versions-query.dto';
import { HistoryDbPrismaService } from '../../history-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class VersionsService {
  constructor(private readonly historyDbPrisma: HistoryDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async listVersions(
    query: HistoryVersionsQuery,
  ): Promise<HistoryListVersionsResponse[]> {
    return callCore('GET', ['history-service', 'versions'], { query });
  }
}
