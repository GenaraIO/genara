import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
  Query,
} from '@nestjs/common';

import { CanDelete } from '../../dto/can-delete.dto';
import { CreateEvent } from '../../dto/create-event.dto';
import { DeleteQuery } from '../../dto/delete-query.dto';
import { EventView } from '../../dto/event-view.dto';
import { SuccessResult } from '../../dto/success-result.dto';
import { UpdateEvent } from '../../dto/update-event.dto';
import { EventsService } from './events.service';

@Controller('project-service')
export class EventsController {
  constructor(private readonly events: EventsService) {}

  @Post('/:projectId/events')
  createEvent(
    @Param('projectId') projectId: string,
    @Body() body: CreateEvent,
  ): Promise<EventView> {
    return this.events.createEvent(projectId, body);
  }

  @Get('/:projectId/events')
  listEvents(@Param('projectId') projectId: string): Promise<EventView[]> {
    return this.events.listEvents(projectId);
  }

  @Get('/:projectId/events/:id')
  getEvent(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<EventView> {
    return this.events.getEvent(projectId, id);
  }

  @Delete('/:projectId/events/:id')
  deleteEvent(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Query() query: DeleteQuery,
  ): Promise<SuccessResult> {
    return this.events.deleteEvent(projectId, id, query);
  }

  @Patch('/:projectId/events/:id')
  updateEvent(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: UpdateEvent,
  ): Promise<EventView> {
    return this.events.updateEvent(projectId, id, body);
  }

  @Get('/:projectId/events/:id/can-delete')
  canDeleteEvent(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<CanDelete> {
    return this.events.canDeleteEvent(projectId, id);
  }
}
