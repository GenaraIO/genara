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

import { ActorView } from '../../dto/actor-view.dto';
import { CanDelete } from '../../dto/can-delete.dto';
import { CreateActor } from '../../dto/create-actor.dto';
import { DeleteQuery } from '../../dto/delete-query.dto';
import { SuccessResult } from '../../dto/success-result.dto';
import { UpdateActor } from '../../dto/update-actor.dto';
import { ActorsService } from './actors.service';

@Controller('project-service')
export class ActorsController {
  constructor(private readonly actors: ActorsService) {}

  @Post('/:projectId/actors')
  createActor(
    @Param('projectId') projectId: string,
    @Body() body: CreateActor,
  ): Promise<ActorView> {
    return this.actors.createActor(projectId, body);
  }

  @Get('/:projectId/actors')
  listActors(@Param('projectId') projectId: string): Promise<ActorView[]> {
    return this.actors.listActors(projectId);
  }

  @Patch('/:projectId/actors/:id')
  updateActor(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: UpdateActor,
  ): Promise<ActorView> {
    return this.actors.updateActor(projectId, id, body);
  }

  @Delete('/:projectId/actors/:id')
  deleteActor(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Query() query: DeleteQuery,
  ): Promise<SuccessResult> {
    return this.actors.deleteActor(projectId, id, query);
  }

  @Get('/:projectId/actors/:id')
  getActor(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<ActorView> {
    return this.actors.getActor(projectId, id);
  }

  @Get('/:projectId/actors/:id/can-delete')
  canDeleteActor(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<CanDelete> {
    return this.actors.canDeleteActor(projectId, id);
  }
}
