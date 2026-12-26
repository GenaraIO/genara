import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { SlugAvailabilityQuery } from '../../dto/slug-availability-query.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class SlugAvailabilityService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async checkSlugAvailability(
    projectId: string,
    query: SlugAvailabilityQuery,
  ): Promise<unknown> {
    return callCore('GET', ['project-service', projectId, 'slug-availability'], { query });
  }
}
