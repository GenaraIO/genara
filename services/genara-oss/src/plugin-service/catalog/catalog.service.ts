import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { PluginManifest } from '../../dto/plugin-manifest.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';

@Injectable()
export class CatalogService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService) {}

  async catalog2(): Promise<PluginManifest[]> {
    return callCore('GET', ['plugin-service', 'catalog']);
  }
}
