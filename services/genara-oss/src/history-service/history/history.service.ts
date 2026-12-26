import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { HistoryRestoreBody } from '../../dto/history-restore-body.dto';
import type { HistoryRestorePath } from '../../dto/history-restore-path.dto';
import type { HistoryRestoreResponse } from '../../dto/history-restore-response.dto';
import { HistoryDbPrismaService } from '../../history-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';
import { DataTypesService } from '../../project-service/data-types/data-types.service';

@Injectable()
export class HistoryService {
  constructor(
    private readonly dataTypes: DataTypesService,
    private readonly historyDbPrisma: HistoryDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async restore(
    params: HistoryRestorePath,
    body: HistoryRestoreBody,
  ): Promise<HistoryRestoreResponse> {
    return callCore('POST', ['history-service', params.projectId, 'history', params.entityType, params.entityId, 'restore'], { body });
  }
}
