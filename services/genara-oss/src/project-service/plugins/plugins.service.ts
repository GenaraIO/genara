import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { PluginInstallation } from '../../dto/plugin-installation.dto';
import type { PluginParams } from '../../dto/plugin-params.dto';
import type { RemovePluginQuery } from '../../dto/remove-plugin-query.dto';
import type { RemovedPlugin } from '../../dto/removed-plugin.dto';
import type { StoredInstallation } from '../../dto/stored-installation.dto';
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

  async pluginsOverview(projectId: string): Promise<StoredInstallation[]> {
    return callCore('GET', ['project-service', projectId, 'plugins']);
  }

  async removePlugin(
    params: PluginParams,
    query: RemovePluginQuery,
  ): Promise<RemovedPlugin> {
    return callCore('DELETE', ['project-service', params.projectId, 'plugins', params.namespace, params.name], { query });
  }

  async updatePlugin(
    params: PluginParams,
    body: UpdatePlugin,
  ): Promise<PluginInstallation> {
    return callCore('PATCH', ['project-service', params.projectId, 'plugins', params.namespace, params.name], { body });
  }
}
