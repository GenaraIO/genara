import { Controller, Get, Param, Query } from '@nestjs/common';

import { SearchQuery } from '../../dto/search-query.dto';
import { SearchService } from './search.service';

@Controller('project-service')
export class SearchController {
  constructor(private readonly search: SearchService) {}

  @Get('/:projectId/search')
  search2(
    @Param('projectId') projectId: string,
    @Query() query: SearchQuery,
  ): Promise<unknown> {
    return this.search.search2(projectId, query);
  }
}
