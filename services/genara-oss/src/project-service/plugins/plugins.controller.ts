import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Query,
} from '@nestjs/common';

import { PluginInstallation } from '../../dto/plugin-installation.dto';
import { PluginParams } from '../../dto/plugin-params.dto';
import { RemovePluginQuery } from '../../dto/remove-plugin-query.dto';
import { RemovedPlugin } from '../../dto/removed-plugin.dto';
import { StoredInstallation } from '../../dto/stored-installation.dto';
import { UpdatePlugin } from '../../dto/update-plugin.dto';
import { PluginsService } from './plugins.service';

@Controller('project-service')
export class PluginsController {
  constructor(private readonly plugins: PluginsService) {}

  @Get('/:projectId/plugins')
  pluginsOverview(
    @Param('projectId') projectId: string,
  ): Promise<StoredInstallation[]> {
    return this.plugins.pluginsOverview(projectId);
  }

  @Delete('/:projectId/plugins/:namespace/:name')
  removePlugin(
    @Param() params: PluginParams,
    @Query() query: RemovePluginQuery,
  ): Promise<RemovedPlugin> {
    return this.plugins.removePlugin(params, query);
  }

  @Patch('/:projectId/plugins/:namespace/:name')
  updatePlugin(
    @Param() params: PluginParams,
    @Body() body: UpdatePlugin,
  ): Promise<PluginInstallation> {
    return this.plugins.updatePlugin(params, body);
  }
}
