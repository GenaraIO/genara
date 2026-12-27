import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Post,
  Put,
  Query,
} from '@nestjs/common';

import { CanDelete } from '../../dto/can-delete.dto';
import { CreateTable } from '../../dto/create-table.dto';
import { DeleteQuery } from '../../dto/delete-query.dto';
import { DesignHint } from '../../dto/design-hint.dto';
import { ReplaceTable } from '../../dto/replace-table.dto';
import { TableView } from '../../dto/table-view.dto';
import { TablesService } from './tables.service';

@Controller('project-service')
export class TablesController {
  constructor(private readonly tables: TablesService) {}

  @Get('/:projectId/tables')
  listTables(@Param('projectId') projectId: string): Promise<TableView[]> {
    return this.tables.listTables(projectId);
  }

  @Post('/:projectId/tables')
  createTable(
    @Param('projectId') projectId: string,
    @Body() body: CreateTable,
  ): Promise<TableView> {
    return this.tables.createTable(projectId, body);
  }

  @Get('/:projectId/tables/design-hints')
  listTableDesignHints(
    @Param('projectId') projectId: string,
  ): Promise<DesignHint[]> {
    return this.tables.listTableDesignHints(projectId);
  }

  @Delete('/:projectId/tables/:id')
  deleteTable(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Query() query: DeleteQuery,
  ): Promise<TableView> {
    return this.tables.deleteTable(projectId, id, query);
  }

  @Get('/:projectId/tables/:id')
  getTable(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<TableView> {
    return this.tables.getTable(projectId, id);
  }

  @Put('/:projectId/tables/:id')
  replaceTable(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: ReplaceTable,
  ): Promise<TableView> {
    return this.tables.replaceTable(projectId, id, body);
  }

  @Get('/:projectId/tables/:id/can-delete')
  canDeleteTable(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<CanDelete> {
    return this.tables.canDeleteTable(projectId, id);
  }
}
