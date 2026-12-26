import { Body, Controller, Delete, Get, Param, Patch } from '@nestjs/common';

import { PluginParams } from '../../dto/plugin-params.dto';
import { UpdatePlugin } from '../../dto/update-plugin.dto';
import { PluginsService } from './plugins.service';

@Controller('project-service')
export class PluginsController {
  constructor(private readonly plugins: PluginsService) {}

  @Get('/:projectId/plugins')
  pluginsOverview(@Param('projectId') projectId: string): Promise<unknown> {
    return this.plugins.pluginsOverview(projectId);
  }

  @Delete('/:projectId/plugins/:namespace/:name')
  removePlugin(@Param() params: PluginParams): Promise<unknown> {
    return this.plugins.removePlugin(params);
  }

  @Patch('/:projectId/plugins/:namespace/:name')
  updatePlugin(
    @Param() params: PluginParams,
    @Body() body: UpdatePlugin,
  ): Promise<unknown> {
    return this.plugins.updatePlugin(params, body);
  }
}
