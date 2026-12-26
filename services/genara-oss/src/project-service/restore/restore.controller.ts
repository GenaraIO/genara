import { Controller, Param, Post } from '@nestjs/common';
import { RestoreService } from './restore.service';

@Controller('project-service')
export class RestoreController {
  constructor(private readonly restore: RestoreService) {}

  @Post('/:projectId/restore')
  restoreProject(@Param('projectId') projectId: string): Promise<unknown> {
    return this.restore.restoreProject(projectId);
  }
}
