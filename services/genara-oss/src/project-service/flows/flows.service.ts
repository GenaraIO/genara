import { Injectable } from '@nestjs/common';
import { callCore } from '../../call-core';
import type { CreateFlow } from '../../dto/create-flow.dto';
import type { FlowCanvasView } from '../../dto/flow-canvas-view.dto';
import type { FlowCanvas } from '../../dto/flow-canvas.dto';
import type { FlowConnection } from '../../dto/flow-connection.dto';
import type { FlowConnectionsView } from '../../dto/flow-connections-view.dto';
import type { FlowLayoutView } from '../../dto/flow-layout-view.dto';
import type { FlowPaletteView } from '../../dto/flow-palette-view.dto';
import type { FlowStateView } from '../../dto/flow-state-view.dto';
import type { FlowView } from '../../dto/flow-view.dto';
import type { UpdateFlow } from '../../dto/update-flow.dto';
import { RecordService } from '../../history-service/record/record.service';
import { LocalDbPrismaService } from '../../local-db.prisma.service';
import { ProjectDbPrismaService } from '../../project-db.prisma.service';

@Injectable()
export class FlowsService {
  constructor(
    private readonly record: RecordService,
    private readonly localDbPrisma: LocalDbPrismaService,
    private readonly projectDbPrisma: ProjectDbPrismaService,
  ) {}

  async listFlows(projectId: string): Promise<FlowView[]> {
    return callCore('GET', ['project-service', projectId, 'flows']);
  }

  async createFlow(projectId: string, body: CreateFlow): Promise<FlowView> {
    return callCore('POST', ['project-service', projectId, 'flows'], { body });
  }

  async flowPalette(projectId: string): Promise<FlowPaletteView> {
    return callCore('GET', ['project-service', projectId, 'flows', 'palette']);
  }

  async updateFlow(
    projectId: string,
    id: string,
    body: UpdateFlow,
  ): Promise<FlowView> {
    return callCore('PATCH', ['project-service', projectId, 'flows', id], { body });
  }

  async getFlow(projectId: string, id: string): Promise<FlowView> {
    return callCore('GET', ['project-service', projectId, 'flows', id]);
  }

  async deleteFlow(projectId: string, id: string): Promise<FlowView> {
    return callCore('DELETE', ['project-service', projectId, 'flows', id]);
  }

  async readFlowState(projectId: string, id: string): Promise<FlowStateView> {
    return callCore('GET', ['project-service', projectId, 'flows', id, 'state']);
  }

  async getFlowCanvas(projectId: string, id: string): Promise<FlowCanvasView> {
    return callCore('GET', ['project-service', projectId, 'flows', id, 'canvas']);
  }

  async saveFlowCanvas(
    projectId: string,
    id: string,
    body: FlowCanvas,
  ): Promise<FlowCanvasView> {
    return callCore('PUT', ['project-service', projectId, 'flows', id, 'canvas'], { body });
  }

  async layoutFlow(projectId: string, id: string): Promise<FlowLayoutView> {
    return callCore('POST', ['project-service', projectId, 'flows', id, 'layout']);
  }

  async addFlowConnection(
    projectId: string,
    id: string,
    body: FlowConnection,
  ): Promise<FlowConnectionsView> {
    return callCore('POST', ['project-service', projectId, 'flows', id, 'connections'], { body });
  }

  async removeFlowConnection(
    projectId: string,
    id: string,
    connectionId: string,
  ): Promise<FlowConnectionsView> {
    return callCore('DELETE', ['project-service', projectId, 'flows', id, 'connections', connectionId]);
  }
}
