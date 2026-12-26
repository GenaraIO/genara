import { Controller, Delete, Param } from '@nestjs/common';
import { PurgeService } from './purge.service';

@Controller('project-service')
export class PurgeController {
  constructor(private readonly purge: PurgeService) {}

  @Delete('/:projectId/purge')
  purgeProject(@Param('projectId') projectId: string): Promise<unknown> {
    return this.purge.purgeProject(projectId);
  }
}
