import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { PluginParams } from '../../dto/plugin-params.dto';
import type { UpdatePlugin } from '../../dto/update-plugin.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { CatalogService } from '../../plugin-service/catalog/catalog.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class PluginsService {
  constructor(
    private readonly catalog: CatalogService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async pluginsOverview(projectId: string): Promise<unknown> {
    return callCore('GET', ['project-service', projectId, 'plugins']);
  }

  async removePlugin(params: PluginParams): Promise<unknown> {
    return callCore('DELETE', ['project-service', params.projectId, 'plugins', params.namespace, params.name]);
  }

  async updatePlugin(
    params: PluginParams,
    body: UpdatePlugin,
  ): Promise<unknown> {
    return callCore('PATCH', ['project-service', params.projectId, 'plugins', params.namespace, params.name], { body });
  }
}
