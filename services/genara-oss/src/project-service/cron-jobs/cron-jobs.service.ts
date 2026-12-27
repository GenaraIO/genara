import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { CanDelete } from '../../dto/can-delete.dto';
import type { CreateCronJob } from '../../dto/create-cron-job.dto';
import type { CronJobView } from '../../dto/cron-job-view.dto';
import type { DeleteQuery } from '../../dto/delete-query.dto';
import type { SuccessResult } from '../../dto/success-result.dto';
import type { UpdateCronJob } from '../../dto/update-cron-job.dto';
import { RecordService } from '../../history-local/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class CronJobsService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async createCronJob(
    projectId: string,
    body: CreateCronJob,
  ): Promise<CronJobView> {
    return callCore('POST', ['project-service', projectId, 'cron-jobs'], { body });
  }

  async listCronJobs(projectId: string): Promise<CronJobView[]> {
    return callCore('GET', ['project-service', projectId, 'cron-jobs']);
  }

  async getCronJob(projectId: string, id: string): Promise<CronJobView> {
    return callCore('GET', ['project-service', projectId, 'cron-jobs', id]);
  }

  async updateCronJob(
    projectId: string,
    id: string,
    body: UpdateCronJob,
  ): Promise<CronJobView> {
    return callCore('PATCH', ['project-service', projectId, 'cron-jobs', id], { body });
  }

  async deleteCronJob(
    projectId: string,
    id: string,
    query: DeleteQuery,
  ): Promise<SuccessResult> {
    return callCore('DELETE', ['project-service', projectId, 'cron-jobs', id], { query });
  }

  async canDeleteCronJob(projectId: string, id: string): Promise<CanDelete> {
    return callCore('GET', ['project-service', projectId, 'cron-jobs', id, 'can-delete']);
  }
}
