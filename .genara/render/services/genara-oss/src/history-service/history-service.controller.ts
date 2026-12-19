import { Body, Controller, Get, HttpCode, Param, Post, Query } from '@nestjs/common';
import { HistoryListFeedResponse } from '../dto/history-list-feed-response.dto';
import { HistoryRestoreResponse } from '../dto/history-restore-response.dto';
import { ListFeed } from '../dto/list-feed.dto';
import { RestoreBody } from '../dto/restore-body.dto';
import { RestoreParams } from '../dto/restore-params.dto';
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
  listFeed(@Query() query: ListFeed): Promise<HistoryListFeedResponse[]> {
    return this.service.listFeed(query);
  }

  @Post('/:projectId/history/:entityType/:entityId/restore')
  @HttpCode(200)
  restore(@Param() params: RestoreParams, @Body() body: RestoreBody): Promise<HistoryRestoreResponse> {
    return this.service.restore(params, body);
  }
}
