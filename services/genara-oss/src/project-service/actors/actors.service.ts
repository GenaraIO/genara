import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { ActorView } from '../../dto/actor-view.dto';
import type { CanDelete } from '../../dto/can-delete.dto';
import type { CreateActor } from '../../dto/create-actor.dto';
import type { DeleteQuery } from '../../dto/delete-query.dto';
import type { SuccessResult } from '../../dto/success-result.dto';
import type { UpdateActor } from '../../dto/update-actor.dto';
import { RecordService } from '../../history-local/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class ActorsService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async createActor(projectId: string, body: CreateActor): Promise<ActorView> {
    return callCore('POST', ['project-service', projectId, 'actors'], { body });
  }

  async listActors(projectId: string): Promise<ActorView[]> {
    return callCore('GET', ['project-service', projectId, 'actors']);
  }

  async updateActor(
    projectId: string,
    id: string,
    body: UpdateActor,
  ): Promise<ActorView> {
    return callCore('PATCH', ['project-service', projectId, 'actors', id], { body });
  }

  async deleteActor(
    projectId: string,
    id: string,
    query: DeleteQuery,
  ): Promise<SuccessResult> {
    return callCore('DELETE', ['project-service', projectId, 'actors', id], { query });
  }

  async getActor(projectId: string, id: string): Promise<ActorView> {
    return callCore('GET', ['project-service', projectId, 'actors', id]);
  }

  async canDeleteActor(projectId: string, id: string): Promise<CanDelete> {
    return callCore('GET', ['project-service', projectId, 'actors', id, 'can-delete']);
  }
}
