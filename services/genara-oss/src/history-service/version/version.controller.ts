import { Controller, Get, Query } from '@nestjs/common';

import {
  HistoryListVersionsResponse,
} from '../../dto/history-list-versions-response.dto';
import { HistoryVersionQuery } from '../../dto/history-version-query.dto';
import { VersionService } from './version.service';

@Controller('history-service')
export class VersionController {
  constructor(private readonly version: VersionService) {}

  @Get('/version')
  getVersion(
    @Query() query: HistoryVersionQuery,
  ): Promise<HistoryListVersionsResponse> {
    return this.version.getVersion(query);
  }
}
