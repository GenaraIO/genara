import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { RunRecord } from '../../dto/run-record.dto';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ArtifactsService } from '../../plugin-service/artifacts/artifacts.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class ExportService {
  constructor(
    private readonly artifacts: ArtifactsService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async startExport(projectId: string): Promise<string> {
    return callCore('POST', ['project-service', projectId, 'export']);
  }

  async runInstantExport(projectId: string): Promise<string> {
    return callCore('POST', ['project-service', projectId, 'export', 'instant']);
  }

  async readRenderPlan(projectId: string): Promise<string> {
    return callCore('GET', ['project-service', projectId, 'export', 'plan']);
  }

  async listExportRuns(projectId: string): Promise<RunRecord[]> {
    return callCore('GET', ['project-service', projectId, 'export', 'runs']);
  }

  async getExportRun(projectId: string, runId: string): Promise<RunRecord> {
    return callCore('GET', ['project-service', projectId, 'export', 'runs', runId]);
  }
}
