import { Controller, Get } from '@nestjs/common';
import { ProjectsService } from './projects.service';

@Controller('ui-service')
export class ProjectsController {
  constructor(private readonly projects: ProjectsService) {}

  @Get('/projects')
  listProjects(): Promise<unknown> {
    return this.projects.listProjects();
  }
}
