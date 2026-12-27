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
import { CreateDataType } from '../../dto/create-data-type.dto';
import { DataTypeUsage } from '../../dto/data-type-usage.dto';
import { DataTypeView } from '../../dto/data-type-view.dto';
import { DeleteQuery } from '../../dto/delete-query.dto';
import { SuccessResult } from '../../dto/success-result.dto';
import { UpdateDataType } from '../../dto/update-data-type.dto';
import { DataTypesService } from './data-types.service';

@Controller('project-service')
export class DataTypesController {
  constructor(private readonly dataTypes: DataTypesService) {}

  @Post('/:projectId/data-types')
  createDataType(
    @Param('projectId') projectId: string,
    @Body() body: CreateDataType,
  ): Promise<DataTypeView> {
    return this.dataTypes.createDataType(projectId, body);
  }

  @Get('/:projectId/data-types')
  listDataTypes(
    @Param('projectId') projectId: string,
  ): Promise<DataTypeView[]> {
    return this.dataTypes.listDataTypes(projectId);
  }

  @Get('/:projectId/data-types/references')
  dataTypeReferences(
    @Param('projectId') projectId: string,
  ): Promise<DataTypeUsage[]> {
    return this.dataTypes.dataTypeReferences(projectId);
  }

  @Get('/:projectId/data-types/:id')
  getDataType(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<DataTypeView> {
    return this.dataTypes.getDataType(projectId, id);
  }

  @Delete('/:projectId/data-types/:id')
  deleteDataType(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Query() query: DeleteQuery,
  ): Promise<SuccessResult> {
    return this.dataTypes.deleteDataType(projectId, id, query);
  }

  @Patch('/:projectId/data-types/:id')
  updateDataType(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: UpdateDataType,
  ): Promise<DataTypeView> {
    return this.dataTypes.updateDataType(projectId, id, body);
  }

  @Get('/:projectId/data-types/:id/can-delete')
  canDeleteDataType(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<CanDelete> {
    return this.dataTypes.canDeleteDataType(projectId, id);
  }
}
