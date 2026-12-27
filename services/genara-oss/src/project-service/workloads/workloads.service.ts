import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { CreateWorkload } from '../../dto/create-workload.dto';
import type { SuccessResult } from '../../dto/success-result.dto';
import type { UpdateWorkload } from '../../dto/update-workload.dto';
import type { WorkloadView } from '../../dto/workload-view.dto';
import { RecordService } from '../../history-local/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class WorkloadsService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async listWorkloads(projectId: string): Promise<WorkloadView[]> {
    return callCore('GET', ['project-service', projectId, 'workloads']);
  }

  async createWorkload(
    projectId: string,
    body: CreateWorkload,
  ): Promise<WorkloadView> {
    return callCore('POST', ['project-service', projectId, 'workloads'], { body });
  }

  async getWorkload(projectId: string, id: string): Promise<WorkloadView> {
    return callCore('GET', ['project-service', projectId, 'workloads', id]);
  }

  async updateWorkload(
    projectId: string,
    id: string,
    body: UpdateWorkload,
  ): Promise<WorkloadView> {
    return callCore('PATCH', ['project-service', projectId, 'workloads', id], { body });
  }

  async deleteWorkload(projectId: string, id: string): Promise<SuccessResult> {
    return callCore('DELETE', ['project-service', projectId, 'workloads', id]);
  }
}
