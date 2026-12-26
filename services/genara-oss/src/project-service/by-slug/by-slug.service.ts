import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { ProjectSlugRef } from '../../dto/project-slug-ref.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class BySlugService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async resolveProjectSlug(slug: string): Promise<ProjectSlugRef> {
    return callCore('GET', ['project-service', 'by-slug', slug]);
  }
}
