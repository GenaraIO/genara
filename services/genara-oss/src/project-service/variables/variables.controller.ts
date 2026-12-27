import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';

import { CreateVariable } from '../../dto/create-variable.dto';
import { ImportVariables } from '../../dto/import-variables.dto';
import { SuccessResult } from '../../dto/success-result.dto';
import { UpdateVariable } from '../../dto/update-variable.dto';
import { VariableImportView } from '../../dto/variable-import-view.dto';
import { VariableView } from '../../dto/variable-view.dto';
import { VariablesService } from './variables.service';

@Controller('project-service')
export class VariablesController {
  constructor(private readonly variables: VariablesService) {}

  @Get('/:projectId/variables')
  listVariables(
    @Param('projectId') projectId: string,
  ): Promise<VariableView[]> {
    return this.variables.listVariables(projectId);
  }

  @Post('/:projectId/variables')
  createVariable(
    @Param('projectId') projectId: string,
    @Body() body: CreateVariable,
  ): Promise<VariableView> {
    return this.variables.createVariable(projectId, body);
  }

  @Post('/:projectId/variables/import')
  @HttpCode(200)
  importVariables(
    @Param('projectId') projectId: string,
    @Body() body: ImportVariables,
  ): Promise<VariableImportView> {
    return this.variables.importVariables(projectId, body);
  }

  @Get('/:projectId/variables/:id')
  getVariable(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<VariableView> {
    return this.variables.getVariable(projectId, id);
  }

  @Delete('/:projectId/variables/:id')
  deleteVariable(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<SuccessResult> {
    return this.variables.deleteVariable(projectId, id);
  }

  @Patch('/:projectId/variables/:id')
  updateVariable(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: UpdateVariable,
  ): Promise<VariableView> {
    return this.variables.updateVariable(projectId, id, body);
  }
}
