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
import { CreateFunction } from '../../dto/create-function.dto';
import { DeleteQuery } from '../../dto/delete-query.dto';
import { FunctionQuery } from '../../dto/function-query.dto';
import { FunctionView } from '../../dto/function-view.dto';
import { SuccessResult } from '../../dto/success-result.dto';
import { UpdateFunction } from '../../dto/update-function.dto';
import { FunctionsService } from './functions.service';

@Controller('project-service')
export class FunctionsController {
  constructor(private readonly functions: FunctionsService) {}

  @Get('/:projectId/functions')
  listFunctions(
    @Param('projectId') projectId: string,
    @Query() query: FunctionQuery,
  ): Promise<FunctionView[]> {
    return this.functions.listFunctions(projectId, query);
  }

  @Post('/:projectId/functions')
  createFunction(
    @Param('projectId') projectId: string,
    @Body() body: CreateFunction,
  ): Promise<FunctionView> {
    return this.functions.createFunction(projectId, body);
  }

  @Patch('/:projectId/functions/:id')
  updateFunction(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: UpdateFunction,
  ): Promise<FunctionView> {
    return this.functions.updateFunction(projectId, id, body);
  }

  @Delete('/:projectId/functions/:id')
  deleteFunction(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Query() query: DeleteQuery,
  ): Promise<SuccessResult> {
    return this.functions.deleteFunction(projectId, id, query);
  }

  @Get('/:projectId/functions/:id')
  getFunction(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<FunctionView> {
    return this.functions.getFunction(projectId, id);
  }

  @Get('/:projectId/functions/:id/can-delete')
  canDeleteFunction(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<CanDelete> {
    return this.functions.canDeleteFunction(projectId, id);
  }
}
