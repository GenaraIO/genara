import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { SearchQuery } from '../../dto/search-query.dto';
import type { SearchResult } from '../../dto/search-result.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class SearchService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async search2(projectId: string, query: SearchQuery): Promise<SearchResult[]> {
    return callCore('GET', ['project-service', projectId, 'search'], { query });
  }
}
