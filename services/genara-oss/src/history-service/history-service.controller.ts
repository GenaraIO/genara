import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { HistoryFeedQuery } from '../dto/history-feed-query.dto';
import { HistoryListFeedResponse } from '../dto/history-list-feed-response.dto';
import { HistoryRestoreBody } from '../dto/history-restore-body.dto';
import { HistoryRestorePath } from '../dto/history-restore-path.dto';
import { HistoryRestoreResponse } from '../dto/history-restore-response.dto';
import { HistoryServiceService } from './history-service.service';

// Same prefix the gateway gives each service, so routes of two services cannot collide.
@Controller('history-service')
export class HistoryServiceController {
  constructor(private readonly service: HistoryServiceService) {}

  @Get('/:projectId/changes/stream')
  changesStream(): Promise<void> {
    return this.service.changesStream();
  }

  @Get('/feed')
  listFeed(@Query() query: HistoryFeedQuery): Promise<HistoryListFeedResponse[]> {
    return this.service.listFeed(query);
  }

  @Post('/:projectId/history/:entityType/:entityId/restore')
  @HttpCode(200)
  restore(@Param() params: HistoryRestorePath, @Body() body: HistoryRestoreBody): Promise<HistoryRestoreResponse> {
    return this.service.restore(params, body);
  }
}
