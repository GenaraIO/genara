import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { ImportProject } from '../../dto/import-project.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class ImportService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async applyImport(body: ImportProject): Promise<unknown> {
    return callCore('POST', ['project-service', 'import'], { body });
  }
}
