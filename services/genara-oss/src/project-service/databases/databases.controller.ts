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
import { CreateDatabase } from '../../dto/create-database.dto';
import { DatabaseView } from '../../dto/database-view.dto';
import { DeleteQuery } from '../../dto/delete-query.dto';
import { UpdateDatabase } from '../../dto/update-database.dto';
import { DatabasesService } from './databases.service';

@Controller('project-service')
export class DatabasesController {
  constructor(private readonly databases: DatabasesService) {}

  @Get('/:projectId/databases')
  listDatabases(
    @Param('projectId') projectId: string,
  ): Promise<DatabaseView[]> {
    return this.databases.listDatabases(projectId);
  }

  @Post('/:projectId/databases')
  createDatabase(
    @Param('projectId') projectId: string,
    @Body() body: CreateDatabase,
  ): Promise<DatabaseView> {
    return this.databases.createDatabase(projectId, body);
  }

  @Get('/:projectId/databases/:id')
  getDatabase(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<DatabaseView> {
    return this.databases.getDatabase(projectId, id);
  }

  @Delete('/:projectId/databases/:id')
  deleteDatabase(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Query() query: DeleteQuery,
  ): Promise<DatabaseView> {
    return this.databases.deleteDatabase(projectId, id, query);
  }

  @Patch('/:projectId/databases/:id')
  updateDatabase(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: UpdateDatabase,
  ): Promise<DatabaseView> {
    return this.databases.updateDatabase(projectId, id, body);
  }

  @Get('/:projectId/databases/:id/can-delete')
  canDeleteDatabase(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<CanDelete> {
    return this.databases.canDeleteDatabase(projectId, id);
  }
}
