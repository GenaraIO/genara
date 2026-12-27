import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { CanDelete } from '../../dto/can-delete.dto';
import type { CollectionView } from '../../dto/collection-view.dto';
import type { CreateCollection } from '../../dto/create-collection.dto';
import type { DeleteQuery } from '../../dto/delete-query.dto';
import type { ReplaceCollection } from '../../dto/replace-collection.dto';
import { RecordService } from '../../history-local/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class CollectionsService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async listCollections(projectId: string): Promise<CollectionView[]> {
    return callCore('GET', ['project-service', projectId, 'collections']);
  }

  async createCollection(
    projectId: string,
    body: CreateCollection,
  ): Promise<CollectionView> {
    return callCore('POST', ['project-service', projectId, 'collections'], { body });
  }

  async replaceCollection(
    projectId: string,
    id: string,
    body: ReplaceCollection,
  ): Promise<CollectionView> {
    return callCore('PUT', ['project-service', projectId, 'collections', id], { body });
  }

  async deleteCollection(
    projectId: string,
    id: string,
    query: DeleteQuery,
  ): Promise<CollectionView> {
    return callCore('DELETE', ['project-service', projectId, 'collections', id], { query });
  }

  async getCollection(projectId: string, id: string): Promise<CollectionView> {
    return callCore('GET', ['project-service', projectId, 'collections', id]);
  }

  async canDeleteCollection(
    projectId: string,
    id: string,
  ): Promise<CanDelete> {
    return callCore('GET', ['project-service', projectId, 'collections', id, 'can-delete']);
  }
}
