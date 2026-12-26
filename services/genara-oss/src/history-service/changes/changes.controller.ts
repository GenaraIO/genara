import { Controller, Get, Param } from '@nestjs/common';
import { ChangesService } from './changes.service';

@Controller('history-service')
export class ChangesController {
  constructor(private readonly changes: ChangesService) {}

  @Get('/:projectId/changes/stream')
  changesStream(@Param('projectId') projectId: string): Promise<unknown> {
    return this.changes.changesStream(projectId);
  }
}
