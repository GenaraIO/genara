import { Controller, Get, Query } from '@nestjs/common';

import {
  HistoryListVersionsResponse,
} from '../../dto/history-list-versions-response.dto';
import { HistoryVersionsQuery } from '../../dto/history-versions-query.dto';
import { VersionsService } from './versions.service';

@Controller('history-service')
export class VersionsController {
  constructor(private readonly versions: VersionsService) {}

  @Get('/versions')
  listVersions(
    @Query() query: HistoryVersionsQuery,
  ): Promise<HistoryListVersionsResponse[]> {
    return this.versions.listVersions(query);
  }
}
