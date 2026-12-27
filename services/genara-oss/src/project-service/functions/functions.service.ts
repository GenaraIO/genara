import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { CanDelete } from '../../dto/can-delete.dto';
import type { CreateFunction } from '../../dto/create-function.dto';
import type { DeleteQuery } from '../../dto/delete-query.dto';
import type { FunctionQuery } from '../../dto/function-query.dto';
import type { FunctionView } from '../../dto/function-view.dto';
import type { SuccessResult } from '../../dto/success-result.dto';
import type { UpdateFunction } from '../../dto/update-function.dto';
import { RecordService } from '../../history-local/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class FunctionsService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async listFunctions(
    projectId: string,
    query: FunctionQuery,
  ): Promise<FunctionView[]> {
    return callCore('GET', ['project-service', projectId, 'functions'], { query });
  }

  async createFunction(
    projectId: string,
    body: CreateFunction,
  ): Promise<FunctionView> {
    return callCore('POST', ['project-service', projectId, 'functions'], { body });
  }

  async updateFunction(
    projectId: string,
    id: string,
    body: UpdateFunction,
  ): Promise<FunctionView> {
    return callCore('PATCH', ['project-service', projectId, 'functions', id], { body });
  }

  async deleteFunction(
    projectId: string,
    id: string,
    query: DeleteQuery,
  ): Promise<SuccessResult> {
    return callCore('DELETE', ['project-service', projectId, 'functions', id], { query });
  }

  async getFunction(projectId: string, id: string): Promise<FunctionView> {
    return callCore('GET', ['project-service', projectId, 'functions', id]);
  }

  async canDeleteFunction(projectId: string, id: string): Promise<CanDelete> {
    return callCore('GET', ['project-service', projectId, 'functions', id, 'can-delete']);
  }
}
