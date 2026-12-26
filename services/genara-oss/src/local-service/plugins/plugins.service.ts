import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import { LocalDbPrismaService } from '../../local-db.prisma.service';

@Injectable()
export class PluginsService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService) {}

  async listLocalPlugins(): Promise<unknown> {
    return callCore('GET', ['local-service', 'plugins']);
  }

  async registerLocalPlugin(): Promise<unknown> {
    return callCore('POST', ['local-service', 'plugins']);
  }
}
