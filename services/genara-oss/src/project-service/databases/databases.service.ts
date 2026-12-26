import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { CanDelete } from '../../dto/can-delete.dto';
import type { CreateDatabase } from '../../dto/create-database.dto';
import type { DatabaseView } from '../../dto/database-view.dto';
import type { DeleteQuery } from '../../dto/delete-query.dto';
import type { UpdateDatabase } from '../../dto/update-database.dto';
import { RecordService } from '../../history-service/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class DatabasesService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async listDatabases(projectId: string): Promise<DatabaseView[]> {
    return callCore('GET', ['project-service', projectId, 'databases']);
  }

  async createDatabase(
    projectId: string,
    body: CreateDatabase,
  ): Promise<DatabaseView> {
    return callCore('POST', ['project-service', projectId, 'databases'], { body });
  }

  async getDatabase(projectId: string, id: string): Promise<DatabaseView> {
    return callCore('GET', ['project-service', projectId, 'databases', id]);
  }

  async deleteDatabase(
    projectId: string,
    id: string,
    query: DeleteQuery,
  ): Promise<DatabaseView> {
    return callCore('DELETE', ['project-service', projectId, 'databases', id], { query });
  }

  async updateDatabase(
    projectId: string,
    id: string,
    body: UpdateDatabase,
  ): Promise<DatabaseView> {
    return callCore('PATCH', ['project-service', projectId, 'databases', id], { body });
  }

  async canDeleteDatabase(projectId: string, id: string): Promise<CanDelete> {
    return callCore('GET', ['project-service', projectId, 'databases', id, 'can-delete']);
  }
}
