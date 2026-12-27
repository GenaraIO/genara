import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
} from '@nestjs/common';

import { CreateFlow } from '../../dto/create-flow.dto';
import { FlowCanvasView } from '../../dto/flow-canvas-view.dto';
import { FlowCanvas } from '../../dto/flow-canvas.dto';
import { FlowConnection } from '../../dto/flow-connection.dto';
import { FlowConnectionsView } from '../../dto/flow-connections-view.dto';
import { FlowLayoutView } from '../../dto/flow-layout-view.dto';
import { FlowPaletteView } from '../../dto/flow-palette-view.dto';
import { FlowView } from '../../dto/flow-view.dto';
import { SavedFlowCanvas } from '../../dto/saved-flow-canvas.dto';
import { SuccessResult } from '../../dto/success-result.dto';
import { UpdateFlow } from '../../dto/update-flow.dto';
import { FlowsService } from './flows.service';

@Controller('project-service')
export class FlowsController {
  constructor(private readonly flows: FlowsService) {}

  @Get('/:projectId/flows')
  listFlows(@Param('projectId') projectId: string): Promise<FlowView[]> {
    return this.flows.listFlows(projectId);
  }

  @Post('/:projectId/flows')
  createFlow(
    @Param('projectId') projectId: string,
    @Body() body: CreateFlow,
  ): Promise<FlowView> {
    return this.flows.createFlow(projectId, body);
  }

  @Get('/:projectId/flows/palette')
  flowPalette(@Param('projectId') projectId: string): Promise<FlowPaletteView> {
    return this.flows.flowPalette(projectId);
  }

  @Patch('/:projectId/flows/:id')
  updateFlow(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: UpdateFlow,
  ): Promise<FlowView> {
    return this.flows.updateFlow(projectId, id, body);
  }

  @Get('/:projectId/flows/:id')
  getFlow(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<FlowView> {
    return this.flows.getFlow(projectId, id);
  }

  @Delete('/:projectId/flows/:id')
  deleteFlow(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<SuccessResult> {
    return this.flows.deleteFlow(projectId, id);
  }

  @Get('/:projectId/flows/:id/canvas')
  getFlowCanvas(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<FlowCanvasView> {
    return this.flows.getFlowCanvas(projectId, id);
  }

  @Put('/:projectId/flows/:id/canvas')
  saveFlowCanvas(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: FlowCanvas,
  ): Promise<SavedFlowCanvas> {
    return this.flows.saveFlowCanvas(projectId, id, body);
  }

  @Post('/:projectId/flows/:id/layout')
  @HttpCode(200)
  layoutFlow(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
  ): Promise<FlowLayoutView> {
    return this.flows.layoutFlow(projectId, id);
  }

  @Post('/:projectId/flows/:id/connections')
  @HttpCode(200)
  addFlowConnection(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Body() body: FlowConnection,
  ): Promise<FlowConnectionsView> {
    return this.flows.addFlowConnection(projectId, id, body);
  }

  @Delete('/:projectId/flows/:id/connections/:connectionId')
  removeFlowConnection(
    @Param('projectId') projectId: string,
    @Param('id') id: string,
    @Param('connectionId') connectionId: string,
  ): Promise<FlowConnectionsView> {
    return this.flows.removeFlowConnection(projectId, id, connectionId);
  }
}
