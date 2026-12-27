import { Body, Controller, Param, Post } from '@nestjs/common';

import { DuplicateProject } from '../../dto/duplicate-project.dto';
import { DuplicatedProject } from '../../dto/duplicated-project.dto';
import { DuplicateService } from './duplicate.service';

@Controller('project-service')
export class DuplicateController {
  constructor(private readonly duplicate: DuplicateService) {}

  @Post('/:projectId/duplicate')
  duplicateProject(
    @Param('projectId') projectId: string,
    @Body() body: DuplicateProject,
  ): Promise<DuplicatedProject> {
    return this.duplicate.duplicateProject(projectId, body);
  }
}
