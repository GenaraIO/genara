import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import { CreateProjectRequest } from '../../dto/create-project-request.dto';
import { CreateProjectResponse } from '../../dto/create-project-response.dto';
import { DeleteProjectResponse } from '../../dto/delete-project-response.dto';
import { FindProjectResponse } from '../../dto/find-project-response.dto';
import { FindProject } from '../../dto/find-project.dto';
import { GetProjectResponse } from '../../dto/get-project-response.dto';
import { UpdateProjectRequest } from '../../dto/update-project-request.dto';
import { UpdateProjectResponse } from '../../dto/update-project-response.dto';
import { ProjectServiceService } from './project-service.service';

@Controller('project-service')
export class ProjectServiceController {
  constructor(private readonly projectService: ProjectServiceService) {}

  @Post('/')
  createProject(
    @Body() body: CreateProjectRequest,
  ): Promise<CreateProjectResponse> {
    return this.projectService.createProject(body);
  }

  @Get('/')
  findProjects(@Query() query: FindProject): Promise<FindProjectResponse> {
    return this.projectService.findProjects(query);
  }

  @Delete('/:projectId')
  deleteProject(
    @Param('projectId') projectId: string,
  ): Promise<DeleteProjectResponse> {
    return this.projectService.deleteProject(projectId);
  }

  @Patch('/:projectId')
  updateProject(
    @Param('projectId') projectId: string,
    @Body() body: UpdateProjectRequest,
  ): Promise<UpdateProjectResponse> {
    return this.projectService.updateProject(projectId, body);
  }

  @Get('/:projectId')
  getProject(
    @Param('projectId') projectId: string,
  ): Promise<GetProjectResponse> {
    return this.projectService.getProject(projectId);
  }
}
