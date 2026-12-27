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

import { CanDelete } from '../../dto/can-delete.dto';
import { CreateCronJob } from '../../dto/create-cron-job.dto';
import { CronJobView } from '../../dto/cron-job-view.dto';
import { DeleteQuery } from '../../dto/delete-query.dto';
import { SuccessResult } from '../../dto/success-result.dto';
import { UpdateCronJob } from '../../dto/update-cron-job.dto';
import { CronJobsService } from './cron-jobs.service';

@Controller('project-service')
export class CronJobsController {
  constructor(private readonly cronJobs: CronJobsService) {}

  @Post('/:projectId/cron-jobs')
  createCronJob(
    @Param('projectId') projectId: string,
    @Body() body: CreateCronJob,
  ): Promise<CronJobView> {
    return this.cronJobs.createCronJob(projectId, body);
  }

  @Get('/:projectId/cron-jobs')
  listCronJobs(@Param('projectId') projectId: string): Promise<CronJobView[]> {
    return this.cronJobs.listCronJobs(projectId);
  }

  @Get('/:projectId/cron-jobs/:id')
  getCronJob(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<CronJobView> {
    return this.cronJobs.getCronJob(projectId, id);
  }

  @Patch('/:projectId/cron-jobs/:id')
  updateCronJob(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: UpdateCronJob,
  ): Promise<CronJobView> {
    return this.cronJobs.updateCronJob(projectId, id, body);
  }

  @Delete('/:projectId/cron-jobs/:id')
  deleteCronJob(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Query() query: DeleteQuery,
  ): Promise<SuccessResult> {
    return this.cronJobs.deleteCronJob(projectId, id, query);
  }

  @Get('/:projectId/cron-jobs/:id/can-delete')
  canDeleteCronJob(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<CanDelete> {
    return this.cronJobs.canDeleteCronJob(projectId, id);
  }
}
