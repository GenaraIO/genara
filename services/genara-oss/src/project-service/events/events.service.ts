import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { CanDelete } from '../../dto/can-delete.dto';
import type { CreateEvent } from '../../dto/create-event.dto';
import type { DeleteQuery } from '../../dto/delete-query.dto';
import type { EventView } from '../../dto/event-view.dto';
import type { SuccessResult } from '../../dto/success-result.dto';
import type { UpdateEvent } from '../../dto/update-event.dto';
import { RecordService } from '../../history-local/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class EventsService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async createEvent(projectId: string, body: CreateEvent): Promise<EventView> {
    return callCore('POST', ['project-service', projectId, 'events'], { body });
  }

  async listEvents(projectId: string): Promise<EventView[]> {
    return callCore('GET', ['project-service', projectId, 'events']);
  }

  async getEvent(projectId: string, id: string): Promise<EventView> {
    return callCore('GET', ['project-service', projectId, 'events', id]);
  }

  async deleteEvent(
    projectId: string,
    id: string,
    query: DeleteQuery,
  ): Promise<SuccessResult> {
    return callCore('DELETE', ['project-service', projectId, 'events', id], { query });
  }

  async updateEvent(
    projectId: string,
    id: string,
    body: UpdateEvent,
  ): Promise<EventView> {
    return callCore('PATCH', ['project-service', projectId, 'events', id], { body });
  }

  async canDeleteEvent(projectId: string, id: string): Promise<CanDelete> {
    return callCore('GET', ['project-service', projectId, 'events', id, 'can-delete']);
  }
}
