import { Body, Controller, HttpCode, Param, Post } from '@nestjs/common';

import { HistoryRestoreBody } from '../../dto/history-restore-body.dto';
import { HistoryRestorePath } from '../../dto/history-restore-path.dto';
import { HistoryRestoreResponse } from '../../dto/history-restore-response.dto';
import { HistoryService } from './history.service';

@Controller('history-service')
export class HistoryController {
  constructor(private readonly history: HistoryService) {}

  @Post('/:projectId/history/:entityType/:entityId/restore')
  @HttpCode(200)
  restore(
    @Param() params: HistoryRestorePath,
    @Body() body: HistoryRestoreBody,
  ): Promise<HistoryRestoreResponse> {
    return this.history.restore(params, body);
  }
}
