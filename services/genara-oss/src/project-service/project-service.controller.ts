import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { CreateProjectRequest } from '../dto/create-project-request.dto';
import { CreateProjectResponse } from '../dto/create-project-response.dto';
import { PluginParams } from '../dto/plugin-params.dto';
import { ProjectGraphResponse } from '../dto/project-graph-response.dto';
import { UpdatePlugin } from '../dto/update-plugin.dto';
import { ProjectServiceService } from './project-service.service';

// Same prefix the gateway gives each service, so routes of two services cannot collide.
@Controller('project-service')
export class ProjectServiceController {
  constructor(private readonly service: ProjectServiceService) {}

  @Post('/')
  createProject(@Body() body: CreateProjectRequest): Promise<CreateProjectResponse> {
    return this.service.createProject(body);
  }

  @Get('/:projectId/graph')
  getProjectGraph(): Promise<ProjectGraphResponse> {
    return this.service.getProjectGraph();
  }

  @Get('/:projectId/plugins')
  pluginsOverview(): Promise<void> {
    return this.service.pluginsOverview();
  }

  @Patch('/:projectId/plugins/:namespaceId/:name')
  updatePlugin(@Param() params: PluginParams, @Body() body: UpdatePlugin): Promise<void> {
    return this.service.updatePlugin(params, body);
  }
}
