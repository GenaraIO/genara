import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { HistoryFeedQuery } from '../../dto/history-feed-query.dto';
import type { HistoryListFeedResponse } from '../../dto/history-list-feed-response.dto';
import { HistoryDbPrismaService } from '../../history-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class FeedService {
  constructor(private readonly historyDbPrisma: HistoryDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async listFeed(query: HistoryFeedQuery): Promise<HistoryListFeedResponse[]> {
    return callCore('GET', ['history-service', 'feed'], { query });
  }
}
