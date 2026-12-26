import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { ContributionsResult } from '../../dto/contributions-result.dto';
import type { ProjectRef } from '../../dto/project-ref.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';

@Injectable()
export class ContributionsService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService) {}

  async contributions2(query: ProjectRef): Promise<ContributionsResult> {
    return callCore('GET', ['plugin-service', 'contributions'], { query });
  }
}
