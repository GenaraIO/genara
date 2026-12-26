import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { ChangeProjectSlug } from '../../dto/change-project-slug.dto';
import type { GetProjectResponse } from '../../dto/get-project-response.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class SlugService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async changeProjectSlug(
    projectId: string,
    body: ChangeProjectSlug,
  ): Promise<GetProjectResponse> {
    return callCore('PUT', ['project-service', projectId, 'slug'], { body });
  }
}
