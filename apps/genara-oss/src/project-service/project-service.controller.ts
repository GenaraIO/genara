import { Body, Controller, Get, Param, Patch } from '@nestjs/common';
import { PluginParams } from '../dto/plugin-params.dto';
import { UpdatePlugin } from '../dto/update-plugin.dto';
import { ProjectServiceService } from './project-service.service';

// Same prefix the gateway gives each service, so routes of two services cannot collide.
@Controller('project-service')
export class ProjectServiceController {
  constructor(private readonly service: ProjectServiceService) {}

  @Get('/:projectId/plugins')
  pluginsOverview(): Promise<void> {
    return this.service.pluginsOverview();
  }

  @Patch('/:projectId/plugins/:namespaceId/:name')
  updatePlugin(@Param() params: PluginParams, @Body() body: UpdatePlugin): Promise<void> {
    return this.service.updatePlugin(params, body);
  }
}
