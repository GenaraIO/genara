import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { CanDelete } from '../../dto/can-delete.dto';
import type { CreateExternalTool } from '../../dto/create-external-tool.dto';
import type { ExternalToolView } from '../../dto/external-tool-view.dto';
import type { UpdateExternalTool } from '../../dto/update-external-tool.dto';
import { RecordService } from '../../history-service/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class ExternalToolsService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async listExternalTools(projectId: string): Promise<ExternalToolView[]> {
    return callCore('GET', ['project-service', projectId, 'external-tools']);
  }

  async createExternalTool(
    projectId: string,
    body: CreateExternalTool,
  ): Promise<ExternalToolView> {
    return callCore('POST', ['project-service', projectId, 'external-tools'], { body });
  }

  async deleteExternalTool(
    projectId: string,
    id: string,
  ): Promise<ExternalToolView> {
    return callCore('DELETE', ['project-service', projectId, 'external-tools', id]);
  }

  async updateExternalTool(
    projectId: string,
    id: string,
    body: UpdateExternalTool,
  ): Promise<ExternalToolView> {
    return callCore('PATCH', ['project-service', projectId, 'external-tools', id], { body });
  }

  async getExternalTool(
    projectId: string,
    id: string,
  ): Promise<ExternalToolView> {
    return callCore('GET', ['project-service', projectId, 'external-tools', id]);
  }

  async canDeleteExternalTool(
    projectId: string,
    id: string,
  ): Promise<CanDelete> {
    return callCore('GET', ['project-service', projectId, 'external-tools', id, 'can-delete']);
  }
}
