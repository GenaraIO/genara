import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  Patch,
  Post,
} from '@nestjs/common';

import { CanDelete } from '../../dto/can-delete.dto';
import { CreateExternalTool } from '../../dto/create-external-tool.dto';
import { ExternalToolView } from '../../dto/external-tool-view.dto';
import { UpdateExternalTool } from '../../dto/update-external-tool.dto';
import { ExternalToolsService } from './external-tools.service';

@Controller('project-service')
export class ExternalToolsController {
  constructor(private readonly externalTools: ExternalToolsService) {}

  @Get('/:projectId/external-tools')
  listExternalTools(
    @Param('projectId') projectId: string,
  ): Promise<ExternalToolView[]> {
    return this.externalTools.listExternalTools(projectId);
  }

  @Post('/:projectId/external-tools')
  createExternalTool(
    @Param('projectId') projectId: string,
    @Body() body: CreateExternalTool,
  ): Promise<ExternalToolView> {
    return this.externalTools.createExternalTool(projectId, body);
  }

  @Delete('/:projectId/external-tools/:id')
  deleteExternalTool(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<ExternalToolView> {
    return this.externalTools.deleteExternalTool(projectId, id);
  }

  @Patch('/:projectId/external-tools/:id')
  updateExternalTool(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: UpdateExternalTool,
  ): Promise<ExternalToolView> {
    return this.externalTools.updateExternalTool(projectId, id, body);
  }

  @Get('/:projectId/external-tools/:id')
  getExternalTool(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<ExternalToolView> {
    return this.externalTools.getExternalTool(projectId, id);
  }

  @Get('/:projectId/external-tools/:id/can-delete')
  canDeleteExternalTool(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<CanDelete> {
    return this.externalTools.canDeleteExternalTool(projectId, id);
  }
}
