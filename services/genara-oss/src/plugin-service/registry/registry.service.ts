import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { RegistryStatus } from '../../dto/registry-status.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';

@Injectable()
export class RegistryService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService) {}

  async readRegistryStatus(): Promise<RegistryStatus> {
    return callCore('GET', ['plugin-service', 'registry', 'status']);
  }
}
