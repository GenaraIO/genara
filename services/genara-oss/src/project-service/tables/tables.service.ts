import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { CanDelete } from '../../dto/can-delete.dto';
import type { CreateTable } from '../../dto/create-table.dto';
import type { DeleteQuery } from '../../dto/delete-query.dto';
import type { DesignHintDraft } from '../../dto/design-hint-draft.dto';
import type { DesignHint } from '../../dto/design-hint.dto';
import type { ReplaceTable } from '../../dto/replace-table.dto';
import type { TableView } from '../../dto/table-view.dto';
import { RecordService } from '../../history-local/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class TablesService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async listTables(projectId: string): Promise<TableView[]> {
    return callCore('GET', ['project-service', projectId, 'tables']);
  }

  async createTable(projectId: string, body: CreateTable): Promise<TableView> {
    return callCore('POST', ['project-service', projectId, 'tables'], { body });
  }

  async listTableDesignHints(projectId: string): Promise<DesignHint[]> {
    return callCore('GET', ['project-service', projectId, 'tables', 'design-hints']);
  }

  async checkTableDesignHints(
    projectId: string,
    body: DesignHintDraft,
  ): Promise<DesignHint[]> {
    return callCore('POST', ['project-service', projectId, 'tables', 'design-hints'], { body });
  }

  async deleteTable(
    projectId: string,
    id: string,
    query: DeleteQuery,
  ): Promise<TableView> {
    return callCore('DELETE', ['project-service', projectId, 'tables', id], { query });
  }

  async getTable(projectId: string, id: string): Promise<TableView> {
    return callCore('GET', ['project-service', projectId, 'tables', id]);
  }

  async replaceTable(
    projectId: string,
    id: string,
    body: ReplaceTable,
  ): Promise<TableView> {
    return callCore('PUT', ['project-service', projectId, 'tables', id], { body });
  }

  async canDeleteTable(projectId: string, id: string): Promise<CanDelete> {
    return callCore('GET', ['project-service', projectId, 'tables', id, 'can-delete']);
  }
}
