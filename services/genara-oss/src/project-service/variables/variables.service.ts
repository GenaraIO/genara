import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { CreateVariable } from '../../dto/create-variable.dto';
import type { ImportVariables } from '../../dto/import-variables.dto';
import type { SuccessResult } from '../../dto/success-result.dto';
import type { UpdateVariable } from '../../dto/update-variable.dto';
import type { VariableImportView } from '../../dto/variable-import-view.dto';
import type { VariableView } from '../../dto/variable-view.dto';
import { RecordService } from '../../history-local/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class VariablesService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async listVariables(projectId: string): Promise<VariableView[]> {
    return callCore('GET', ['project-service', projectId, 'variables']);
  }

  async createVariable(
    projectId: string,
    body: CreateVariable,
  ): Promise<VariableView> {
    return callCore('POST', ['project-service', projectId, 'variables'], { body });
  }

  async importVariables(
    projectId: string,
    body: ImportVariables,
  ): Promise<VariableImportView> {
    return callCore('POST', ['project-service', projectId, 'variables', 'import'], { body });
  }

  async getVariable(projectId: string, id: string): Promise<VariableView> {
    return callCore('GET', ['project-service', projectId, 'variables', id]);
  }

  async deleteVariable(projectId: string, id: string): Promise<SuccessResult> {
    return callCore('DELETE', ['project-service', projectId, 'variables', id]);
  }

  async updateVariable(
    projectId: string,
    id: string,
    body: UpdateVariable,
  ): Promise<VariableView> {
    return callCore('PATCH', ['project-service', projectId, 'variables', id], { body });
  }
}
