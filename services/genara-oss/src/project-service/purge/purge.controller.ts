import { Controller, Delete, Param } from '@nestjs/common';

import { PurgedProject } from '../../dto/purged-project.dto';
import { PurgeService } from './purge.service';

@Controller('project-service')
export class PurgeController {
  constructor(private readonly purge: PurgeService) {}

  @Delete('/:projectId/purge')
  purgeProject(@Param('projectId') projectId: string): Promise<PurgedProject> {
    return this.purge.purgeProject(projectId);
  }
}
