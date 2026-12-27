import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { PredefinedDataType } from '../../dto/predefined-data-type.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class PredefinedDataTypesService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async predefinedDataTypes2(): Promise<PredefinedDataType[]> {
    return callCore('GET', ['project-service', 'predefined-data-types']);
  }
}
