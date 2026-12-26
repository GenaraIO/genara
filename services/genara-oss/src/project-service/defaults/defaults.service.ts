import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { ProjectDefaults } from '../../dto/project-defaults.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class DefaultsService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async readProjectDefaults(): Promise<ProjectDefaults> {
    return callCore('GET', ['project-service', 'defaults']);
  }
}
