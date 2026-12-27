import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';

import { CreateWorkload } from '../../dto/create-workload.dto';
import { SuccessResult } from '../../dto/success-result.dto';
import { UpdateWorkload } from '../../dto/update-workload.dto';
import { WorkloadView } from '../../dto/workload-view.dto';
import { WorkloadsService } from './workloads.service';

@Controller('project-service')
export class WorkloadsController {
  constructor(private readonly workloads: WorkloadsService) {}

  @Get('/:projectId/workloads')
  listWorkloads(
    @Param('projectId') projectId: string,
  ): Promise<WorkloadView[]> {
    return this.workloads.listWorkloads(projectId);
  }

  @Post('/:projectId/workloads')
  createWorkload(
    @Param('projectId') projectId: string,
    @Body() body: CreateWorkload,
  ): Promise<WorkloadView> {
    return this.workloads.createWorkload(projectId, body);
  }

  @Get('/:projectId/workloads/:id')
  getWorkload(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<WorkloadView> {
    return this.workloads.getWorkload(projectId, id);
  }

  @Patch('/:projectId/workloads/:id')
  updateWorkload(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: UpdateWorkload,
  ): Promise<WorkloadView> {
    return this.workloads.updateWorkload(projectId, id, body);
  }

  @Delete('/:projectId/workloads/:id')
  deleteWorkload(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<SuccessResult> {
    return this.workloads.deleteWorkload(projectId, id);
  }
}
