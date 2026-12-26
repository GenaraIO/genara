import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { CanDelete } from '../../dto/can-delete.dto';
import type { CreateEnum } from '../../dto/create-enum.dto';
import type { UpdateEnum } from '../../dto/update-enum.dto';
import { RecordService } from '../../history-service/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class EnumsService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async listEnums(projectId: string): Promise<unknown> {
    return callCore('GET', ['project-service', projectId, 'enums']);
  }

  async createEnum(projectId: string, body: CreateEnum): Promise<unknown> {
    return callCore('POST', ['project-service', projectId, 'enums'], { body });
  }

  async getEnum(projectId: string, id: string): Promise<unknown> {
    return callCore('GET', ['project-service', projectId, 'enums', id]);
  }

  async deleteEnum(projectId: string, id: string): Promise<unknown> {
    return callCore('DELETE', ['project-service', projectId, 'enums', id]);
  }

  async updateEnum(
    projectId: string,
    id: string,
    body: UpdateEnum,
  ): Promise<unknown> {
    return callCore('PATCH', ['project-service', projectId, 'enums', id], { body });
  }

  async canDeleteEnum(projectId: string, id: string): Promise<CanDelete> {
    return callCore('GET', ['project-service', projectId, 'enums', id, 'can-delete']);
  }
}
