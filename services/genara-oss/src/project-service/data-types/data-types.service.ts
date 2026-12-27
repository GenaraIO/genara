import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { CanDelete } from '../../dto/can-delete.dto';
import type { CreateDataType } from '../../dto/create-data-type.dto';
import type { DataTypeUsage } from '../../dto/data-type-usage.dto';
import type { DataTypeView } from '../../dto/data-type-view.dto';
import type { DeleteQuery } from '../../dto/delete-query.dto';
import type { SuccessResult } from '../../dto/success-result.dto';
import type { UpdateDataType } from '../../dto/update-data-type.dto';
import { RecordService } from '../../history-local/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class DataTypesService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async createDataType(
    projectId: string,
    body: CreateDataType,
  ): Promise<DataTypeView> {
    return callCore('POST', ['project-service', projectId, 'data-types'], { body });
  }

  async listDataTypes(projectId: string): Promise<DataTypeView[]> {
    return callCore('GET', ['project-service', projectId, 'data-types']);
  }

  async dataTypeReferences(projectId: string): Promise<DataTypeUsage[]> {
    return callCore('GET', ['project-service', projectId, 'data-types', 'references']);
  }

  async getDataType(projectId: string, id: string): Promise<DataTypeView> {
    return callCore('GET', ['project-service', projectId, 'data-types', id]);
  }

  async deleteDataType(
    projectId: string,
    id: string,
    query: DeleteQuery,
  ): Promise<SuccessResult> {
    return callCore('DELETE', ['project-service', projectId, 'data-types', id], { query });
  }

  async updateDataType(
    projectId: string,
    id: string,
    body: UpdateDataType,
  ): Promise<DataTypeView> {
    return callCore('PATCH', ['project-service', projectId, 'data-types', id], { body });
  }

  async canDeleteDataType(projectId: string, id: string): Promise<CanDelete> {
    return callCore('GET', ['project-service', projectId, 'data-types', id, 'can-delete']);
  }
}
