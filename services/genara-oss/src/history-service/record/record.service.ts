import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { RecordHistoryResult } from '../../dto/record-history-result.dto';
import type { RecordHistory } from '../../dto/record-history.dto';
import { HistoryDbPrismaService } from '../../history-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class RecordService {
  constructor(private readonly historyDbPrisma: HistoryDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async record2(body: RecordHistory): Promise<RecordHistoryResult> {
    return callCore('POST', ['history-service', 'record'], { body });
  }
}
