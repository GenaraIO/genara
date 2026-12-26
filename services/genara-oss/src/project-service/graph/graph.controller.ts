import { Controller, Get, Param } from '@nestjs/common';

import { ProjectGraphResponse } from '../../dto/project-graph-response.dto';
import { GraphService } from './graph.service';

@Controller('project-service')
export class GraphController {
  constructor(private readonly graph: GraphService) {}

  @Get('/:projectId/graph')
  getProjectGraph(
    @Param('projectId') projectId: string,
  ): Promise<ProjectGraphResponse> {
    return this.graph.getProjectGraph(projectId);
  }
}
