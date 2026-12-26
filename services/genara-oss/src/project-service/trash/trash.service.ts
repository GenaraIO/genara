import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class TrashService {
  constructor(private readonly localDbPrisma: LocalDbPrismaService, private readonly projectDbPrisma: ProjectDbPrismaService) {}

  async findTrash(): Promise<unknown> {
    return callCore('GET', ['project-service', 'trash']);
  }
}
