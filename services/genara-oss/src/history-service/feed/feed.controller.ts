import { Controller, Get, Query } from '@nestjs/common';

import { HistoryFeedQuery } from '../../dto/history-feed-query.dto';
import {
  HistoryListFeedResponse,
} from '../../dto/history-list-feed-response.dto';
import { FeedService } from './feed.service';

@Controller('history-service')
export class FeedController {
  constructor(private readonly feed: FeedService) {}

  @Get('/feed')
  listFeed(
    @Query() query: HistoryFeedQuery,
  ): Promise<HistoryListFeedResponse[]> {
    return this.feed.listFeed(query);
  }
}
