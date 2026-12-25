import { Inject, Injectable, NotImplementedException, forwardRef } from '@nestjs/common';
import { HistoryFeedQuery } from '../dto/history-feed-query.dto';
import { HistoryListFeedResponse } from '../dto/history-list-feed-response.dto';
import { HistoryListVersionsResponse } from '../dto/history-list-versions-response.dto';
import { HistoryRestoreBody } from '../dto/history-restore-body.dto';
import { HistoryRestorePath } from '../dto/history-restore-path.dto';
import { HistoryRestoreResponse } from '../dto/history-restore-response.dto';
import { HistoryVersionQuery } from '../dto/history-version-query.dto';
import { HistoryVersionsQuery } from '../dto/history-versions-query.dto';
import { PurgeProjectParams } from '../dto/purge-project-params.dto';
import { PurgeProjectResult } from '../dto/purge-project-result.dto';
import { RecordHistoryResult } from '../dto/record-history-result.dto';
import { RecordHistory } from '../dto/record-history.dto';
import { HistoryDbPrismaService } from '../history-db.prisma.service';
import { ProjectServiceService } from '../project-service/project-service.service';

type Relation<T> = T;

@Injectable()
export class HistoryServiceService {
  constructor(
    @Inject(forwardRef(() => ProjectServiceService)) private readonly projectService: Relation<ProjectServiceService>,
    private readonly historyDbPrisma: HistoryDbPrismaService,
  ) {}

  async changesStream(): Promise<void> {
    throw new NotImplementedException('GET /:projectId/changes/stream');
  }

  async getVersion(query: HistoryVersionQuery): Promise<HistoryListVersionsResponse> {
    throw new NotImplementedException('GET /version');
  }

  async listFeed(query: HistoryFeedQuery): Promise<HistoryListFeedResponse[]> {
    throw new NotImplementedException('GET /feed');
  }

  async listVersions(query: HistoryVersionsQuery): Promise<HistoryListVersionsResponse[]> {
    throw new NotImplementedException('GET /versions');
  }

  async purgeProject(params: PurgeProjectParams): Promise<PurgeProjectResult> {
    throw new NotImplementedException('DELETE /:projectId');
  }

  async record(body: RecordHistory): Promise<RecordHistoryResult> {
    throw new NotImplementedException('POST /record');
  }

  async restore(params: HistoryRestorePath, body: HistoryRestoreBody): Promise<HistoryRestoreResponse> {
    throw new NotImplementedException('POST /:projectId/history/:entityType/:entityId/restore');
  }
}
