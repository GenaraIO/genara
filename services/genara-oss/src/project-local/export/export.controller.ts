import { Controller, Get, HttpCode, Param, Post } from '@nestjs/common';

import { RunRecord } from '../../dto/run-record.dto';
import { ExportService } from './export.service';

@Controller('project-local')
export class ExportController {
  constructor(private readonly export_: ExportService) {}

  @Post('/:projectId/export')
  startExport(@Param('projectId') projectId: string): Promise<string> {
    return this.export_.startExport(projectId);
  }

  @Post('/:projectId/export/instant')
  @HttpCode(200)
  runInstantExport(@Param('projectId') projectId: string): Promise<string> {
    return this.export_.runInstantExport(projectId);
  }

  @Get('/:projectId/export/plan')
  readRenderPlan(@Param('projectId') projectId: string): Promise<string> {
    return this.export_.readRenderPlan(projectId);
  }

  @Get('/:projectId/export/runs')
  listExportRuns(@Param('projectId') projectId: string): Promise<RunRecord[]> {
    return this.export_.listExportRuns(projectId);
  }

  @Get('/:projectId/export/runs/:runId')
  getExportRun(
    @Param('projectId') projectId: string,
    @Param('runId') runId: string,
  ): Promise<RunRecord> {
    return this.export_.getExportRun(projectId, runId);
  }
}
